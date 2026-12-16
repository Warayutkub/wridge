//! Shared by the tests that connect fake plugin windows: they pair with TEST_TOKEN, which `paths()` puts
//! in a temp pairing file (never the person's own ~/.wridge/plugin-pairing.json).

use std::path::PathBuf;
use std::sync::OnceLock;

use wridge_server::paths::Paths;

pub const TEST_TOKEN: &str = "wridge-test-token-0123456789abcdef";

/// The repo's own paths, with a pairing file that knows TEST_TOKEN.
pub fn paths() -> Paths {
    static FILE: OnceLock<(tempfile::TempDir, PathBuf)> = OnceLock::new();
    let (_, file) = FILE.get_or_init(|| {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("plugin-pairing.json");
        wridge_server::pairing::add_token(&file, TEST_TOKEN, 0.0).unwrap();
        (dir, file)
    });
    let app_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let root = app_dir.parent().unwrap().parent().unwrap().to_path_buf();
    let mut p = Paths::new(root, app_dir);
    p.pairing_file = file.clone();
    p
}
