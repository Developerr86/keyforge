// Integration test: the Rust daemon_client talking to a REAL `kf daemon` over
// the local socket/pipe — the one IPC link the Node-side tests can't cover.
//
// Spawns the built CLI (../../dist/cli/index.js), unlocks against an isolated
// vault, then drives vault ops through DaemonClient. Requires `node` and a built
// `dist/` (npm run build at the repo root). Run: cargo test

use keyforge_gui_lib::daemon_client::DaemonClient;
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};

#[test]
fn rust_client_talks_to_node_daemon() {
    let tmp = std::env::temp_dir().join(format!("kf-rust-it-{}", std::process::id()));
    std::fs::create_dir_all(&tmp).unwrap();

    let socket = if cfg!(windows) {
        format!(r"\\.\pipe\kf-rust-it-{}", std::process::id())
    } else {
        format!("{}/d.sock", tmp.display())
    };

    // cwd during `cargo test` is the crate dir (gui/src-tauri) → repo dist is ../../dist.
    let cli = "../../dist/cli/index.js";

    let mut child = Command::new("node")
        .args([cli, "daemon", "--socket", &socket])
        .env("KEYFORGE_CONFIG_DIR", &tmp)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("failed to spawn `node kf daemon` — is dist/ built?");

    let mut stdin = child.stdin.take().unwrap();
    stdin.write_all(b"pw\n").unwrap();
    stdin.flush().unwrap();
    // Keep `stdin` alive (held in scope) so the daemon doesn't see EOF.

    let mut reader = BufReader::new(child.stdout.take().unwrap());
    let mut line = String::new();
    reader.read_line(&mut line).unwrap();
    assert!(line.contains("\"ok\":true"), "unexpected handshake: {line}");
    let handshake: serde_json::Value = serde_json::from_str(line.trim()).unwrap();
    let resolved_socket = handshake["socket"].as_str().unwrap().to_string();

    let mut client = DaemonClient::connect(&resolved_socket).expect("Rust client failed to connect");

    // classify — no vault state required
    let classified = client
        .request("vault.classify", serde_json::json!({ "name": "DATABASE_URL", "value": "postgres://h/db" }))
        .expect("classify failed");
    assert_eq!(classified["category"], "urls");

    // add → show round-trips the secret through the encrypted vault
    let added = client
        .request(
            "vault.add",
            serde_json::json!({
                "category": "api-keys", "type": "openai", "name": null,
                "envVarName": "OPENAI_API_KEY", "value": "sk-rust-it", "provider": "openai",
                "isDefault": false, "isMachineLocal": false,
                "lastValidated": null, "isValid": null, "tags": []
            }),
        )
        .expect("add failed");
    assert!(added.get("value").is_none(), "add response must not leak the value");
    let id = added["id"].as_str().unwrap().to_string();

    let shown = client.request("vault.show", serde_json::json!({ "id": id })).expect("show failed");
    assert_eq!(shown["value"], "sk-rust-it");

    let matched = client
        .request("vault.matchEnvVars", serde_json::json!({ "envVarNames": ["OPENAI_API_KEY"] }))
        .expect("match failed");
    assert_eq!(matched[0]["matched"], true);
    assert_eq!(matched[0]["value"], "sk-rust-it");

    let _ = client.request("shutdown", serde_json::json!({}));
    drop(stdin);
    let _ = child.wait();
    let _ = std::fs::remove_dir_all(&tmp);
}
