//! Pairing over a real WebSocket (pairing.rs, bridge.rs), as legacy-node/test/pairing.test.mjs: an unpaired
//! window gets no commands until it types the code; its token then pairs later windows; a made-up one does not.

use std::time::Duration;

use futures::stream::{SplitSink, SplitStream};
use futures::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::net::{TcpListener, TcpStream};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};
use wridge_server::app::App;
use wridge_server::jsjson::stringify;
use wridge_server::paths::Paths;

type Ws = WebSocketStream<MaybeTlsStream<TcpStream>>;

struct Window {
    tx: SplitSink<Ws, Message>,
    rx: SplitStream<Ws>,
}

impl Window {
    async fn open(port: u16, hello: Value) -> Window {
        let (socket, _) = tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{port}")).await.unwrap();
        let (tx, rx) = socket.split();
        let mut w = Window { tx, rx };
        w.send(hello).await;
        w
    }
    async fn send(&mut self, v: Value) {
        self.tx.send(Message::Text(stringify(&v).into())).await.unwrap();
    }
    async fn next(&mut self) -> Value {
        let m = tokio::time::timeout(Duration::from_secs(5), self.rx.next()).await.expect("no message").unwrap().unwrap();
        serde_json::from_str(m.to_text().unwrap()).unwrap()
    }
}

fn wrong(code: &str) -> String {
    format!("{:06}", (code.parse::<u32>().unwrap() + 1) % 1_000_000)
}

#[tokio::test]
async fn an_unpaired_window_gets_no_commands_until_it_types_the_code() {
    let dir = tempfile::tempdir().unwrap();
    let app_dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let mut paths = Paths::new(app_dir.parent().unwrap().parent().unwrap().to_path_buf(), app_dir);
    paths.pairing_file = dir.path().join("sub").join("plugin-pairing.json");
    let ws = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = ws.local_addr().unwrap().port();
    let app = App::new(paths, port, 4999);
    let ws_app = wridge_server::server::ws_router(&app);
    tokio::spawn(async move { axum::serve(ws, ws_app).await });

    // an old plugin (no token) or a web page's iframe: asked to pair, never active
    let mut a = Window::open(port, json!({"type": "hello", "fileName": "Shop", "editorType": "figma"})).await;
    assert_eq!(a.next().await, json!({"type": "pair"}));
    assert_eq!(app.bridge.plugin_connected(), Value::Null);
    let info = app.bridge.pairing_info();
    assert_eq!(info["waiting"], 1);
    let code = info["code"].as_str().unwrap().to_string();
    assert_eq!(code.len(), 6);
    let err = app.bridge.send("get_document_info", json!({}), None).await.unwrap_err().to_string();
    assert!(err.contains("waiting to pair") && err.contains(&format!("type {code}")) && err.contains("localhost:4999"), "{err}");

    a.send(json!({"type": "pair", "code": wrong(&code)})).await;
    assert_eq!(a.next().await, json!({"type": "pair", "error": "wrong"}));
    a.send(json!({"type": "pair", "code": code})).await;
    let paired = a.next().await;
    assert_eq!(paired["type"], "paired");
    let token = paired["token"].as_str().unwrap().to_string();
    assert_eq!(a.next().await["type"], "status");
    assert_eq!(app.bridge.plugin_connected(), json!(true));
    assert_eq!(app.bridge.pairing_info(), Value::Null);
    assert_eq!(app.bridge.open_files(), json!([{"fileName": "Shop", "editorType": "figma", "active": true}]));

    // the token alone pairs the next window; the Node server reads the same file
    let mut b = Window::open(port, json!({"type": "hello", "fileName": "Board", "editorType": "figjam", "token": token})).await;
    assert_eq!(b.next().await["type"], "status");
    assert_eq!(app.bridge.open_files().as_array().unwrap().len(), 2);

    // a made-up token does not
    let mut c = Window::open(port, json!({"type": "hello", "fileName": "Evil", "token": "f".repeat(64)})).await;
    assert_eq!(c.next().await["type"], "pair");
    assert_eq!(app.bridge.open_files().as_array().unwrap().len(), 2);
    assert_eq!(app.bridge.pairing_info()["waiting"], 1);
    // and its commands-looking messages go nowhere
    c.send(json!({"type": "show-app"})).await;
    c.send(json!({"id": "x", "result": {"fileName": "fake"}})).await;
    drop(c);
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(app.bridge.pairing_info(), Value::Null, "a closed window stops waiting");
}
