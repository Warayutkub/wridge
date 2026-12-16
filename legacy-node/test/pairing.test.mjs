// Pairing the plugin (pairing.mjs) and what the bridge lets an unpaired window do (bridge.mjs).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import WebSocket from "ws";
import { createBridge } from "../bridge.mjs";
import { CODE_TTL_MS, LOCK_MS, MAX_LOCK_MS, MAX_WRONG, addToken, createPairing, hashToken } from "../pairing.mjs";

const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tempFile = () => {
  const d = mkdtempSync(join(tmpdir(), "wridge-pairing-test-"));
  dirs.push(d);
  return join(d, "sub", "plugin-pairing.json"); // the folder does not exist yet
};
const wrongCode = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");

test("a code pairs once, and the token it gives is known from then on", () => {
  let t = 1_000;
  const p = createPairing({ file: tempFile(), now: () => t });
  const c = p.code();
  assert.match(c.code, /^\d{6}$/);
  assert.equal(c.expiresAt, 1_000 + CODE_TTL_MS);
  assert.deepEqual(p.code(), c, "the same code until it is used or expires");
  assert.equal(p.isPaired("x".repeat(64)), false);
  const { token } = p.tryCode(` ${c.code.slice(0, 3)} ${c.code.slice(3)} `);
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(p.isPaired(token), true);
  assert.equal(p.isPaired(token.slice(1)), false);
  assert.deepEqual(p.tryCode(c.code), { error: "wrong" }, "a used code is gone");
  const q = createPairing({ file: tempFile() });
  q.code();
  for (const odd of ["12345é", "١٢٣٤٥٦", null, "1234567"]) assert.deepEqual(q.tryCode(odd), { error: "wrong" }, String(odd));
  assert.notEqual(p.code().code, undefined);
  // only the hash is written
  const saved = readFileSync(p.file, "utf8");
  assert.ok(saved.includes(hashToken(token)) && !saved.includes(token));
});

test("wrong codes lock pairing for a minute and replace the code; codes expire", () => {
  let t = 0;
  const p = createPairing({ file: tempFile(), now: () => t });
  const first = p.code().code;
  for (let i = 1; i < MAX_WRONG; i++) assert.deepEqual(p.tryCode(wrongCode(first)), { error: "wrong" });
  assert.deepEqual(p.tryCode(wrongCode(first)), { error: "locked", seconds: LOCK_MS / 1000 });
  assert.equal(p.code(), null, "no code while locked");
  assert.deepEqual(p.tryCode(first), { error: "locked", seconds: 60 }, "even the right code waits");
  t += LOCK_MS;
  const second = p.code();
  assert.ok(second, "a new code after the lock");
  t += CODE_TTL_MS;
  assert.deepEqual(p.tryCode(second.code), { error: "wrong" }, "an expired code no longer pairs");
  assert.notDeepEqual(p.code(), second, "and a new one is made");
  // each further lock doubles, up to an hour; pairing resets it
  const lockAgain = () => {
    let r;
    for (let i = 0; i < MAX_WRONG; i++) r = p.tryCode(wrongCode(p.code()?.code ?? "000000"));
    return r;
  };
  p.tryCode(wrongCode(p.code().code)); // one wrong already counted above, so this lock needs MAX_WRONG - 1 more
  for (let i = 2; i < MAX_WRONG; i++) p.tryCode(wrongCode(p.code().code));
  assert.equal(p.lockedFor(), (2 * LOCK_MS) / 1000);
  const seconds = [];
  for (let i = 0; i < 7; i++) {
    t += p.lockedFor() * 1000;
    seconds.push(lockAgain().seconds);
  }
  assert.deepEqual(seconds, [240, 480, 960, 1920, 3600, 3600, 3600].map((x) => Math.min(x, MAX_LOCK_MS / 1000)));
  t += p.lockedFor() * 1000;
  assert.ok(p.tryCode(p.code().code).token);
  for (let i = 0; i < MAX_WRONG; i++) p.tryCode(wrongCode(p.code().code));
  assert.equal(p.lockedFor(), LOCK_MS / 1000, "back to a minute after pairing");
});

test("the pairing file keeps other tokens and at most 50", () => {
  const file = tempFile();
  for (let i = 0; i < 55; i++) addToken(file, `token-number-${String(i).padStart(4, "0")}`, i);
  const { tokens } = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(tokens.length, 50);
  const p = createPairing({ file });
  assert.equal(p.isPaired("token-number-0054"), true);
  assert.equal(p.isPaired("token-number-0004"), false, "the oldest went");
});

test("an unpaired plugin window gets no commands until it types the code", async () => {
  const pairing = createPairing({ file: tempFile() });
  const bridge = createBridge({ httpPort: 4956, version: "test", guidePath: "none", skillsDir: "none", pairing });
  await new Promise((r) => bridge.wsHttp.listen(4955, "127.0.0.1", r));
  const sockets = [];
  after(() => {
    sockets.forEach((s) => s.close());
    bridge.closePlugins("test over");
  });
  const connect = (hello) => new Promise((resolve, reject) => {
    const ws = new WebSocket("ws://127.0.0.1:4955");
    sockets.push(ws);
    const inbox = [];
    let wake = null;
    ws.on("message", (raw) => { inbox.push(JSON.parse(raw.toString())); wake?.(); });
    const next = async () => {
      while (!inbox.length) await new Promise((r) => (wake = r));
      return inbox.shift();
    };
    ws.on("open", () => { ws.send(JSON.stringify({ type: "hello", editorType: "figma", ...hello })); resolve({ ws, next }); });
    ws.on("error", reject);
  });

  // an old plugin (no token) or a web page's iframe: asked to pair, never active
  const a = await connect({ fileName: "Shop" });
  assert.deepEqual(await a.next(), { type: "pair" });
  assert.equal(bridge.pluginConnected(), null);
  const info = bridge.pairingInfo();
  assert.equal(info.waiting, 1);
  assert.match(info.code, /^\d{6}$/);
  await assert.rejects(bridge.send("get_document_info"), new RegExp(`waiting to pair.*type ${info.code}.*localhost:4956`));
  // replies it makes up are ignored: no command was sent to it
  a.ws.send(JSON.stringify({ id: "x", result: { fileName: "fake" } }));

  a.ws.send(JSON.stringify({ type: "pair", code: wrongCode(info.code) }));
  assert.deepEqual(await a.next(), { type: "pair", error: "wrong" });
  a.ws.send(JSON.stringify({ type: "pair", code: info.code }));
  const paired = await a.next();
  assert.equal(paired.type, "paired");
  assert.equal(pairing.isPaired(paired.token), true);
  const status = await a.next();
  assert.equal(status.type, "status");
  assert.equal("edition" in status, false, "the app edition adds nothing to what the plugin gets");
  assert.equal(bridge.pluginConnected(), true);
  assert.equal(bridge.pairingInfo(), null);
  assert.deepEqual(bridge.openFiles(), [{ fileName: "Shop", editorType: "figma", active: true }]);

  // the token alone pairs the next window (another file, or after Figma reopened)
  const b = await connect({ fileName: "Board", editorType: "figjam", token: paired.token });
  assert.equal((await b.next()).type, "status");
  assert.equal(bridge.openFiles().length, 2);

  // a made-up token does not
  const c = await connect({ fileName: "Evil", token: "f".repeat(64) });
  assert.equal((await c.next()).type, "pair");
  assert.equal(bridge.openFiles().length, 2);
  assert.equal(bridge.pairingInfo().waiting, 1);
});

test("a window waiting to pair may ask to see the code: after its hello, at most once every 3 s", async () => {
  let shown = 0;
  const bridge = createBridge({ httpPort: 4976, version: "test", guidePath: "none", skillsDir: "none", pairing: createPairing({ file: tempFile() }), onShowApp: () => shown++ });
  await new Promise((r) => bridge.wsHttp.listen(4975, "127.0.0.1", r));
  const ws = new WebSocket("ws://127.0.0.1:4975");
  after(() => { ws.close(); bridge.closePlugins("test over"); });
  const first = new Promise((r) => ws.once("message", (raw) => r(JSON.parse(raw.toString()))));
  await new Promise((r, j) => { ws.once("open", r); ws.once("error", j); });
  ws.send(JSON.stringify({ type: "show-app" })); // before its hello: ignored
  ws.send(JSON.stringify({ type: "hello", fileName: "Shop", editorType: "figma" }));
  assert.deepEqual(await first, { type: "pair" });
  ws.send(JSON.stringify({ type: "show-app" }));
  ws.send(JSON.stringify({ type: "show-app" })); // too soon: ignored
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(shown, 1);
  assert.equal(bridge.pluginConnected(), null, "asking to see the code does not pair it");
});
