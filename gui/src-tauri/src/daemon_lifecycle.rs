// Spawns and owns the `kf daemon` process for the app's lifetime (Phase 4 §6).
//
// Flow: spawn `kf daemon --socket <unique>`, write the master password to its
// stdin EXACTLY ONCE (Security 1) and KEEP stdin open (closing it is the daemon's
// shutdown signal), read the single handshake line, then connect the persistent
// socket client. The derived key lives only inside the daemon process; the Rust
// shell never holds the password in any long-lived struct (Security 2) — it is a
// borrowed `&str` dropped when `start_locked` returns.
//
// All vault Tauri commands live here too, since they need the shared DaemonState.

use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::sync::{Arc, Mutex};
use serde_json::{json, Value};

use crate::cli_bridge::resolve_cli;
use crate::daemon_client::DaemonClient;

/// Shared, managed by Tauri. `None` until the vault is unlocked.
#[derive(Default)]
pub struct DaemonState(pub Arc<Mutex<Option<DaemonRuntime>>>);

pub struct DaemonRuntime {
    child: Child,
    /// Held OPEN for the daemon's lifetime — dropping it tells the daemon to exit.
    _stdin: ChildStdin,
    client: DaemonClient,
    socket_path: String,
    pid: u32,
}

#[derive(serde::Serialize, Clone)]
pub struct DaemonStatus {
    pub running: bool,
    pub socket: Option<String>,
    pub pid: Option<u32>,
}

#[derive(serde::Serialize)]
pub struct ErrPayload {
    pub code: String,
    pub message: String,
}

fn err(code: &str, message: impl Into<String>) -> ErrPayload {
    ErrPayload { code: code.into(), message: message.into() }
}

fn unique_socket_path() -> String {
    let pid = std::process::id();
    #[cfg(windows)]
    {
        format!(r"\\.\pipe\keyforge-daemon-{pid}")
    }
    #[cfg(unix)]
    {
        format!("{}/keyforge-daemon-{pid}.sock", std::env::temp_dir().display())
    }
}

/// Spawn + unlock the daemon, storing the runtime. Blocking (PBKDF2 + socket).
fn start_locked(arc: &Arc<Mutex<Option<DaemonRuntime>>>, password: &str) -> Result<DaemonStatus, ErrPayload> {
    // If something is already running (re-unlock), tear it down first.
    if let Some(rt) = arc.lock().map_err(|_| err("INTERNAL", "state poisoned"))?.take() {
        stop_runtime(rt);
    }

    let socket_path = unique_socket_path();
    let inv = resolve_cli();
    let mut args = inv.base_args.clone();
    args.push("daemon".into());
    args.push("--socket".into());
    args.push(socket_path.clone());

    let mut cmd = Command::new(&inv.program);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let mut child = cmd
        .args(&args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| err("DAEMON_SPAWN", format!("could not start the vault daemon: {e}")))?;

    // Send the password once; keep stdin open afterwards.
    let mut stdin = child.stdin.take().ok_or_else(|| err("DAEMON_SPAWN", "no daemon stdin"))?;
    stdin
        .write_all(password.as_bytes())
        .and_then(|_| stdin.write_all(b"\n"))
        .and_then(|_| stdin.flush())
        .map_err(|e| err("DAEMON_SPAWN", format!("failed to send the master password: {e}")))?;

    // Read the single handshake line.
    let stdout = child.stdout.take().ok_or_else(|| err("DAEMON_SPAWN", "no daemon stdout"))?;
    let mut reader = BufReader::new(stdout);
    let mut line = String::new();
    let n = reader
        .read_line(&mut line)
        .map_err(|e| err("DAEMON_PROTO", format!("failed to read the daemon handshake: {e}")))?;
    if n == 0 {
        let mut stderr_text = String::new();
        if let Some(mut se) = child.stderr.take() {
            let _ = se.read_to_string(&mut stderr_text);
        }
        let _ = child.wait();
        let msg = if stderr_text.trim().is_empty() {
            "the daemon exited before sending a handshake".to_string()
        } else {
            stderr_text.trim().to_string()
        };
        return Err(err("DAEMON_EXIT", msg));
    }

    let handshake: Value = serde_json::from_str(line.trim())
        .map_err(|e| err("DAEMON_PROTO", format!("bad handshake JSON: {e}; got: {}", line.trim())))?;
    if !handshake.get("ok").and_then(Value::as_bool).unwrap_or(false) {
        let code = handshake
            .get("error")
            .and_then(|e| e.get("code"))
            .and_then(Value::as_str)
            .unwrap_or("VAULT_LOCK")
            .to_string();
        let message = handshake
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(Value::as_str)
            .unwrap_or("the daemon rejected the password")
            .to_string();
        let _ = child.wait();
        return Err(ErrPayload { code, message });
    }

    let resolved_socket = handshake
        .get("socket")
        .and_then(Value::as_str)
        .unwrap_or(&socket_path)
        .to_string();
    let pid = handshake.get("pid").and_then(Value::as_u64).unwrap_or(0) as u32;

    let client = DaemonClient::connect(&resolved_socket).map_err(|m| {
        let _ = child.kill();
        err("DAEMON_CONNECT", m)
    })?;

    let runtime = DaemonRuntime {
        child,
        _stdin: stdin,
        client,
        socket_path: resolved_socket.clone(),
        pid,
    };
    *arc.lock().map_err(|_| err("INTERNAL", "state poisoned"))? = Some(runtime);

    Ok(DaemonStatus { running: true, socket: Some(resolved_socket), pid: Some(pid) })
}

/// Gracefully stop a runtime: ask it to shut down, then ensure the process dies.
fn stop_runtime(mut rt: DaemonRuntime) {
    let _ = rt.client.request("shutdown", json!({}));
    // Dropping _stdin (by dropping rt at the end) is the EOF shutdown signal too.
    let _ = rt.child.kill();
    let _ = rt.child.wait();
}

fn vault_call_arc(
    arc: &Arc<Mutex<Option<DaemonRuntime>>>,
    op: &str,
    payload: Value,
) -> Result<Value, ErrPayload> {
    let mut guard = arc.lock().map_err(|_| err("INTERNAL", "state poisoned"))?;
    let rt = guard.as_mut().ok_or_else(|| err("LOCKED", "the vault is locked"))?;
    rt.client.request(op, payload).map_err(|m| err("DAEMON", m))
}

fn vault_call(state: &DaemonState, op: &str, payload: Value) -> Result<Value, ErrPayload> {
    vault_call_arc(&state.0, op, payload)
}

// --- Tauri commands ---------------------------------------------------------

#[tauri::command]
pub async fn unlock_vault(
    state: tauri::State<'_, DaemonState>,
    password: String,
) -> Result<DaemonStatus, ErrPayload> {
    let arc = state.0.clone();
    // PBKDF2 + spawn + socket connect are blocking; keep the UI responsive.
    tauri::async_runtime::spawn_blocking(move || start_locked(&arc, &password))
        .await
        .map_err(|e| err("INTERNAL", e.to_string()))?
}

#[tauri::command]
pub fn daemon_status(state: tauri::State<DaemonState>) -> DaemonStatus {
    match state.0.lock() {
        Ok(g) => match g.as_ref() {
            Some(rt) => DaemonStatus { running: true, socket: Some(rt.socket_path.clone()), pid: Some(rt.pid) },
            None => DaemonStatus { running: false, socket: None, pid: None },
        },
        Err(_) => DaemonStatus { running: false, socket: None, pid: None },
    }
}

/// Re-lock without quitting: stop the daemon and return to the Unlock Screen.
#[tauri::command]
pub fn relock_vault(state: tauri::State<DaemonState>) {
    shutdown(&state);
}

/// Stop the daemon (used on re-lock and app exit). Idempotent.
pub fn shutdown(state: &DaemonState) {
    if let Ok(mut g) = state.0.lock() {
        if let Some(rt) = g.take() {
            stop_runtime(rt);
        }
    }
}

#[tauri::command]
pub fn vault_list(state: tauri::State<DaemonState>, category: Option<String>) -> Result<Value, ErrPayload> {
    vault_call(&state, "vault.list", json!({ "category": category }))
}

#[tauri::command]
pub fn vault_get(state: tauri::State<DaemonState>, id: String) -> Result<Value, ErrPayload> {
    vault_call(&state, "vault.get", json!({ "id": id }))
}

#[tauri::command]
pub fn vault_show(state: tauri::State<DaemonState>, id: String) -> Result<Value, ErrPayload> {
    vault_call(&state, "vault.show", json!({ "id": id }))
}

#[tauri::command]
pub fn vault_add(state: tauri::State<DaemonState>, entry: Value) -> Result<Value, ErrPayload> {
    vault_call(&state, "vault.add", entry)
}

#[tauri::command]
pub fn vault_update(state: tauri::State<DaemonState>, id: String, patch: Value) -> Result<Value, ErrPayload> {
    vault_call(&state, "vault.update", json!({ "id": id, "patch": patch }))
}

#[tauri::command]
pub fn vault_delete(state: tauri::State<DaemonState>, id: String) -> Result<Value, ErrPayload> {
    vault_call(&state, "vault.delete", json!({ "id": id }))
}

#[tauri::command]
pub fn vault_set_default(
    state: tauri::State<DaemonState>,
    entry_type: String,
    id: String,
) -> Result<Value, ErrPayload> {
    vault_call(&state, "vault.setDefault", json!({ "type": entry_type, "id": id }))
}

#[tauri::command]
pub fn vault_match_env_vars(
    state: tauri::State<DaemonState>,
    env_var_names: Vec<String>,
) -> Result<Value, ErrPayload> {
    vault_call(&state, "vault.matchEnvVars", json!({ "envVarNames": env_var_names }))
}

#[tauri::command]
pub async fn vault_validate(
    state: tauri::State<'_, DaemonState>,
    id: String,
) -> Result<Value, ErrPayload> {
    // Validation hits a provider API (up to 5s) — run it off the UI thread.
    let arc = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || vault_call_arc(&arc, "vault.validateKey", json!({ "id": id })))
        .await
        .map_err(|e| err("INTERNAL", e.to_string()))?
}

#[tauri::command]
pub fn vault_classify(
    state: tauri::State<DaemonState>,
    name: String,
    value: String,
) -> Result<Value, ErrPayload> {
    vault_call(&state, "vault.classify", json!({ "name": name, "value": value }))
}

#[tauri::command]
pub fn vault_change_master_password(
    state: tauri::State<DaemonState>,
    new_password: String,
) -> Result<Value, ErrPayload> {
    vault_call(&state, "vault.changeMasterPassword", json!({ "newPassword": new_password }))
}

#[tauri::command]
pub fn vault_disable_master_password(
    state: tauri::State<DaemonState>,
) -> Result<Value, ErrPayload> {
    vault_call(&state, "vault.disableMasterPassword", json!({}))
}

#[tauri::command]
pub fn vault_scan_env(
    state: tauri::State<DaemonState>,
    dir: String,
) -> Result<Value, ErrPayload> {
    vault_call(&state, "vault.scanEnv", json!({ "dir": dir }))
}
