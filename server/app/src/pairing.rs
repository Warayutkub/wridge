//! legacy-node/pairing.mjs: pairing the Figma plugin with this computer, once. The plugin port accepts any
//! socket whose Origin is "null" — which a sandboxed iframe on any website also has — so a window only gets
//! commands after it proves it is the person's own plugin: they type a 6-digit code (shown by the AI, the
//! dashboard and the app window, never sent over the socket) into the plugin window, which then keeps a
//! token in figma.clientStorage and sends it with every hello.
//!
//! The tokens' SHA-256 hashes live in one file that the app (Rust or Node) and wridge-frontend share:
//! `~/.wridge/plugin-pairing.json`, or `WRIDGE_PAIRING_FILE` (paths.rs).

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

pub const CODE_TTL_MS: f64 = 10.0 * 60_000.0;
/// Wrong codes allowed before pairing locks (and the code is replaced). The first lock is LOCK_MS; each
/// further one doubles, up to MAX_LOCK_MS, so guessing a code takes months, not hours. Pairing resets it.
pub const MAX_WRONG: u32 = 5;
pub const LOCK_MS: f64 = 60_000.0;
pub const MAX_LOCK_MS: f64 = 60.0 * 60_000.0;
const MAX_TOKENS: usize = 50;

pub fn hash_token(token: &str) -> String {
    Sha256::digest(token.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

/// Equal without an early exit (the time taken does not say how much matched).
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn random_bytes<const N: usize>() -> [u8; N] {
    let mut buf = [0u8; N];
    getrandom::fill(&mut buf).expect("the system random number generator failed");
    buf
}

/// A uniform number below 1 000 000 (crypto.randomInt in Node).
fn random_code() -> String {
    loop {
        let n = u32::from_le_bytes(random_bytes::<4>());
        if n < 4_294_000_000 {
            return format!("{:06}", n % 1_000_000);
        }
    }
}

fn read_tokens(file: &Path) -> Vec<Value> {
    let Ok(text) = std::fs::read_to_string(file) else { return vec![] };
    let Ok(data) = serde_json::from_str::<Value>(&text) else { return vec![] };
    match data.get("tokens") {
        Some(Value::Array(a)) => a.iter().filter(|t| t.get("sha256").map(Value::is_string).unwrap_or(false)).cloned().collect(),
        _ => vec![],
    }
}

/// Adds a token (its hash) to the file; the oldest go past 50.
pub fn add_token(file: &Path, token: &str, now: f64) -> std::io::Result<()> {
    let mut tokens = read_tokens(file);
    tokens.push(json!({"sha256": hash_token(token), "created": now as i64}));
    let tokens: Vec<Value> = tokens.split_off(tokens.len().saturating_sub(MAX_TOKENS));
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = PathBuf::from(format!("{}.{}.tmp", file.display(), std::process::id()));
    std::fs::write(&tmp, format!("{}\n", serde_json::to_string_pretty(&json!({"tokens": tokens})).unwrap()))?;
    std::fs::rename(&tmp, file)
}

#[derive(Clone, Debug, PartialEq)]
pub struct Code {
    pub code: String,
    pub expires_at: f64,
}

#[derive(Debug, PartialEq)]
pub enum Tried {
    /// The code was right: a new token, already saved.
    Token(String),
    Wrong,
    /// Locked for this many seconds.
    Locked(u64),
}

#[derive(Default)]
struct Inner {
    current: Option<Code>,
    wrong: u32,
    locks: i32,
    locked_until: f64,
}

pub struct Pairing {
    pub file: PathBuf,
    now: Box<dyn Fn() -> f64 + Send + Sync>,
    inner: Mutex<Inner>,
}

impl Pairing {
    pub fn new(file: PathBuf) -> Pairing {
        Pairing::with_clock(file, Box::new(crate::guards::now_ms))
    }

    pub fn with_clock(file: PathBuf, now: Box<dyn Fn() -> f64 + Send + Sync>) -> Pairing {
        Pairing { file, now, inner: Mutex::new(Inner::default()) }
    }

    /// Whether `token` was handed out by a pairing on this computer.
    pub fn is_paired(&self, token: Option<&str>) -> bool {
        let Some(token) = token else { return false };
        // JS length: UTF-16 units
        let len = token.encode_utf16().count();
        if !(16..=256).contains(&len) {
            return false;
        }
        let want = hash_token(token);
        read_tokens(&self.file).iter().any(|t| t["sha256"].as_str().map(|h| same(h.as_bytes(), want.as_bytes())).unwrap_or(false))
    }

    fn locked_for_inner(&self, s: &Inner) -> u64 {
        ((s.locked_until - (self.now)()) / 1000.0).ceil().max(0.0) as u64
    }

    /// Seconds left while pairing is locked after wrong codes, else 0.
    pub fn locked_for(&self) -> u64 {
        self.locked_for_inner(&self.inner.lock().unwrap())
    }

    /// The code to type now (a new one when there is none or it expired), or None while locked.
    pub fn code(&self) -> Option<Code> {
        let mut s = self.inner.lock().unwrap();
        if self.locked_for_inner(&s) > 0 {
            return None;
        }
        let now = (self.now)();
        if s.current.as_ref().map(|c| c.expires_at <= now).unwrap_or(true) {
            s.current = Some(Code { code: random_code(), expires_at: now + CODE_TTL_MS });
        }
        s.current.clone()
    }

    pub fn try_code(&self, input: &Value) -> Tried {
        let mut s = self.inner.lock().unwrap();
        let locked = self.locked_for_inner(&s);
        if locked > 0 {
            return Tried::Locked(locked);
        }
        // String(input ?? "") without whitespace
        let typed: String = match input {
            Value::Null => String::new(),
            Value::String(t) => t.clone(),
            other => crate::jsjson::js_string(Some(other)),
        }
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();
        let now = (self.now)();
        let digits = typed.len() == 6 && typed.bytes().all(|b| b.is_ascii_digit());
        let right = s.current.as_ref().map(|c| c.expires_at > now && digits && same(typed.as_bytes(), c.code.as_bytes())).unwrap_or(false);
        if right {
            s.current = None;
            s.wrong = 0;
            s.locks = 0;
            let token: String = random_bytes::<32>().iter().map(|b| format!("{b:02x}")).collect();
            if let Err(e) = add_token(&self.file, &token, now) {
                crate::util::log(&format!("  could not save the plugin pairing ({}): {e}", self.file.display()));
            }
            return Tried::Token(token);
        }
        s.wrong += 1;
        if s.wrong >= MAX_WRONG {
            s.wrong = 0;
            s.current = None;
            s.locked_until = now + (LOCK_MS * 2f64.powi(s.locks)).min(MAX_LOCK_MS);
            s.locks = (s.locks + 1).min(30);
            return Tried::Locked(self.locked_for_inner(&s));
        }
        Tried::Wrong
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Arc;

    fn clock() -> (Arc<AtomicU64>, Box<dyn Fn() -> f64 + Send + Sync>) {
        let t = Arc::new(AtomicU64::new(1_000));
        let c = t.clone();
        (t, Box::new(move || c.load(Ordering::SeqCst) as f64))
    }

    fn wrong(code: &str) -> Value {
        json!(format!("{:06}", (code.parse::<u32>().unwrap() + 1) % 1_000_000))
    }

    #[test]
    fn a_code_pairs_once_and_its_token_is_known() {
        let dir = tempfile::tempdir().unwrap();
        let (_t, now) = clock();
        let p = Pairing::with_clock(dir.path().join("sub").join("plugin-pairing.json"), now);
        let c = p.code().unwrap();
        assert_eq!(c.code.len(), 6);
        assert_eq!(c.expires_at, 1_000.0 + CODE_TTL_MS);
        assert_eq!(p.code().unwrap(), c);
        let typed = format!(" {} {} ", &c.code[..3], &c.code[3..]);
        let Tried::Token(token) = p.try_code(&json!(typed)) else { panic!("not paired") };
        assert_eq!(token.len(), 64);
        assert!(p.is_paired(Some(&token)));
        assert!(!p.is_paired(Some(&token[1..])));
        assert!(!p.is_paired(None));
        assert_eq!(p.try_code(&json!(c.code)), Tried::Wrong, "a used code is gone");
        let saved = std::fs::read_to_string(&p.file).unwrap();
        assert!(saved.contains(&hash_token(&token)) && !saved.contains(&token));
        // the Node server reads the same file
        assert!(saved.starts_with("{\n  \"tokens\": [\n    {\n      \"sha256\": "));
    }

    #[test]
    fn odd_input_is_just_wrong() {
        let dir = tempfile::tempdir().unwrap();
        let p = Pairing::new(dir.path().join("p.json"));
        p.code();
        for odd in [json!("12345é"), json!("١٢٣٤٥٦"), Value::Null, json!("1234567")] {
            assert_eq!(p.try_code(&odd), Tried::Wrong, "{odd}");
        }
    }

    #[test]
    fn wrong_codes_lock_longer_each_time() {
        let dir = tempfile::tempdir().unwrap();
        let (t, now) = clock();
        let p = Pairing::with_clock(dir.path().join("p.json"), now);
        let first = p.code().unwrap().code;
        for _ in 1..MAX_WRONG {
            assert_eq!(p.try_code(&wrong(&first)), Tried::Wrong);
        }
        assert_eq!(p.try_code(&wrong(&first)), Tried::Locked(60));
        assert_eq!(p.code(), None);
        assert_eq!(p.try_code(&json!(first)), Tried::Locked(60));
        let mut seen = vec![];
        for _ in 0..7 {
            t.fetch_add(p.locked_for() * 1000, Ordering::SeqCst);
            let mut r = Tried::Wrong;
            for _ in 0..MAX_WRONG {
                r = p.try_code(&wrong(&p.code().map(|c| c.code).unwrap_or_else(|| "000000".into())));
            }
            seen.push(r);
        }
        assert_eq!(seen, [120, 240, 480, 960, 1920, 3600, 3600].map(Tried::Locked));
        t.fetch_add(p.locked_for() * 1000, Ordering::SeqCst);
        let c = p.code().unwrap();
        t.fetch_add(CODE_TTL_MS as u64, Ordering::SeqCst);
        assert_eq!(p.try_code(&json!(c.code)), Tried::Wrong, "an expired code no longer pairs");
        assert!(matches!(p.try_code(&json!(p.code().unwrap().code)), Tried::Token(_)));
        for _ in 0..MAX_WRONG {
            p.try_code(&wrong(&p.code().unwrap().code));
        }
        assert_eq!(p.locked_for(), 60, "back to a minute after pairing");
    }

    #[test]
    fn the_file_keeps_at_most_50() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("p.json");
        for i in 0..55 {
            add_token(&file, &format!("token-number-{i:04}"), i as f64).unwrap();
        }
        let data: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(data["tokens"].as_array().unwrap().len(), 50);
        let p = Pairing::new(file);
        assert!(p.is_paired(Some("token-number-0054")));
        assert!(!p.is_paired(Some("token-number-0004")));
    }
}
