// Pairing the Figma plugin with this computer, once. The plugin port accepts any socket whose Origin is
// "null" — which a sandboxed iframe on any website also has — so a window only gets commands after it
// proves it is the person's own plugin: they type a 6-digit code (shown by the AI, the dashboard and the
// app window, never sent over the socket) into the plugin window, which then keeps a token in
// figma.clientStorage and sends it with every hello.
//
// The tokens' SHA-256 hashes live in one file that the app (Rust or Node) and wridge-frontend share:
// ~/.wridge/plugin-pairing.json, or WRIDGE_PAIRING_FILE. server/app/src/pairing.rs is the same in Rust.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const CODE_TTL_MS = 10 * 60_000;
/** Wrong codes allowed before pairing locks (and the code is replaced). The first lock is LOCK_MS; each
 * further one doubles, up to MAX_LOCK_MS, so guessing a code takes months, not hours. Pairing resets it. */
export const MAX_WRONG = 5;
export const LOCK_MS = 60_000;
export const MAX_LOCK_MS = 60 * 60_000;
const MAX_TOKENS = 50;

export const pairingFile = () => process.env.WRIDGE_PAIRING_FILE || join(homedir(), ".wridge", "plugin-pairing.json");
export const hashToken = (token) => createHash("sha256").update(String(token)).digest("hex");

function readTokens(file) {
  try {
    const data = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(data?.tokens) ? data.tokens.filter((t) => typeof t?.sha256 === "string") : [];
  } catch {
    return [];
  }
}

/** Adds a token (its hash) to the file; the oldest go past MAX_TOKENS. */
export function addToken(file, token, now = Date.now()) {
  const tokens = [...readTokens(file), { sha256: hashToken(token), created: now }].slice(-MAX_TOKENS);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ tokens }, null, 2)}\n`);
  renameSync(tmp, file);
}

export function createPairing({ file = pairingFile(), now = () => Date.now() } = {}) {
  let current = null; // { code, expiresAt }
  let wrong = 0;
  let locks = 0;
  let lockedUntil = 0;

  return {
    file,
    /** Whether `token` was handed out by a pairing on this computer. */
    isPaired(token) {
      if (typeof token !== "string" || token.length < 16 || token.length > 256) return false;
      const want = Buffer.from(hashToken(token), "hex");
      return readTokens(file).some((t) => {
        const have = Buffer.from(t.sha256, "hex");
        return have.length === want.length && timingSafeEqual(have, want);
      });
    },
    /** Seconds left while pairing is locked after wrong codes, else 0. */
    lockedFor() {
      return Math.max(0, Math.ceil((lockedUntil - now()) / 1000));
    },
    /** The code to type now (a new one when there is none or it expired), or null while locked. */
    code() {
      if (this.lockedFor()) return null;
      if (!current || current.expiresAt <= now()) current = { code: String(randomInt(0, 1_000_000)).padStart(6, "0"), expiresAt: now() + CODE_TTL_MS };
      return { ...current };
    },
    /** The code is right: a new token (already saved). Wrong: { error: "wrong" | "locked", seconds? }. */
    tryCode(input) {
      if (this.lockedFor()) return { error: "locked", seconds: this.lockedFor() };
      const typed = String(input ?? "").replace(/\s+/g, "");
      // only 6 ASCII digits reach timingSafeEqual (it throws on buffers of different lengths)
      if (current && current.expiresAt > now() && /^\d{6}$/.test(typed) && timingSafeEqual(Buffer.from(typed), Buffer.from(current.code))) {
        current = null;
        wrong = 0;
        locks = 0;
        const token = randomBytes(32).toString("hex");
        addToken(file, token, now());
        return { token };
      }
      if (++wrong >= MAX_WRONG) {
        wrong = 0;
        current = null;
        lockedUntil = now() + Math.min(LOCK_MS * 2 ** locks++, MAX_LOCK_MS);
        return { error: "locked", seconds: this.lockedFor() };
      }
      return { error: "wrong" };
    },
  };
}
