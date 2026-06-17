// One-shot `kf <command> --json` subprocess calls (Phase 4 §6A).
//
// This is the bridge for every NON-vault operation: clone, run, stack detection,
// dry-run previews, write-env. It spawns the existing KeyForge CLI, captures its
// single JSON object from stdout, and hands it back to the frontend verbatim. It
// implements NO business logic (Rule 1) — the CLI is the single source of truth.
//
// Vault operations do NOT go through here; they go through the daemon socket
// (daemon_client.rs) so the vault stays unlocked once per launch.

use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use serde_json::Value;

/// How to invoke the KeyForge CLI: the program plus any leading args (e.g. the
/// path to `dist/cli/index.js` when we run it through `node`).
pub struct CliInvocation {
    pub program: String,
    pub base_args: Vec<String>,
}

/// Resolve how to launch `kf`, in priority order:
///   1. `KEYFORGE_CLI` env — either `node:<path-to-index.js>` or a binary path.
///   2. A bundled sidecar named `kf`/`kf.exe` next to the GUI executable.
///   3. Dev fallback: walk up from the cwd to find `dist/cli/index.js` and run it
///      with `node` (the normal `npm run build` layout in this repo).
///   4. `kf` on PATH (installed via `npm link`).
pub fn resolve_cli() -> CliInvocation {
    if let Ok(cli) = std::env::var("KEYFORGE_CLI") {
        if let Some(script) = cli.strip_prefix("node:") {
            return CliInvocation { program: "node".into(), base_args: vec![script.to_string()] };
        }
        if !cli.trim().is_empty() {
            return CliInvocation { program: cli, base_args: vec![] };
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for name in ["kf", "kf.exe"] {
                let candidate = dir.join(name);
                if candidate.exists() {
                    return CliInvocation { program: candidate.to_string_lossy().into(), base_args: vec![] };
                }
            }
        }
    }

    if let Some(script) = find_dist_cli() {
        return CliInvocation { program: "node".into(), base_args: vec![script.to_string_lossy().into()] };
    }

    CliInvocation { program: "kf".into(), base_args: vec![] }
}

/// Walk up from the current directory looking for `dist/cli/index.js`.
fn find_dist_cli() -> Option<PathBuf> {
    let mut dir = std::env::current_dir().ok()?;
    loop {
        let candidate = dir.join("dist").join("cli").join("index.js");
        if candidate.exists() {
            return Some(candidate);
        }
        if !dir.pop() {
            return None;
        }
    }
}

/// Run `kf <args>` and parse its stdout as a single JSON value. `stdin_payload`,
/// when present, is written to the child's stdin (used by `write-env`, whose
/// values must never appear in argv — Security 6).
pub fn run_kf(args: &[String], stdin_payload: Option<&str>) -> Result<Value, String> {
    let inv = resolve_cli();
    let mut full = inv.base_args.clone();
    full.extend_from_slice(args);

    let mut cmd = Command::new(&inv.program);
    cmd.args(&full)
        .stdin(if stdin_payload.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("failed to launch the KeyForge CLI ({}): {e}", inv.program))?;

    if let Some(payload) = stdin_payload {
        let mut stdin = child.stdin.take().ok_or("failed to open CLI stdin")?;
        stdin
            .write_all(payload.as_bytes())
            .map_err(|e| format!("failed to write CLI stdin: {e}"))?;
        // Drop closes stdin so the child sees EOF.
    }

    let output = child
        .wait_with_output()
        .map_err(|e| format!("failed to read CLI output: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let trimmed = stdout.trim();
    if trimmed.is_empty() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "the KeyForge CLI produced no JSON (exit {:?}). stderr: {}",
            output.status.code(),
            stderr.trim()
        ));
    }
    serde_json::from_str::<Value>(trimmed)
        .map_err(|e| format!("could not parse CLI JSON: {e}; stdout was: {trimmed}"))
}

// --- Tauri commands (frontend-callable) -------------------------------------

/// Spawn a blocking `run_kf` call off the UI thread so long clones/installs never
/// freeze the window (Tauri runs sync commands on the main thread).
async fn run_kf_async(args: Vec<String>, stdin_payload: Option<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || run_kf(&args, stdin_payload.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

/// Detect the tech stacks in a local directory without writing anything.
/// Runs `kf run <path> --json --dry-run --no-install --no-env`.
#[tauri::command]
pub async fn detect_stacks(path: String) -> Result<Value, String> {
    run_kf_async(
        vec![
            "run".into(),
            path,
            "--json".into(),
            "--dry-run".into(),
            "--no-install".into(),
            "--no-env".into(),
        ],
        None,
    )
    .await
}

/// Does a vault file already exist? A UI hint only (first-run "create password"
/// vs "enter password") — the daemon/CLI remain authoritative for all vault
/// logic. This just stats the path that src/vault/store.ts uses.
#[tauri::command]
pub fn vault_exists() -> bool {
    let dir = match std::env::var("KEYFORGE_CONFIG_DIR") {
        Ok(d) if !d.trim().is_empty() => PathBuf::from(d),
        _ => default_config_dir(),
    };
    dir.join("vault.enc").exists() && dir.join("config.json").exists()
}

/// Mirrors store.ts baseDir(): `~/.config/keyforge`.
fn default_config_dir() -> PathBuf {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".into());
    PathBuf::from(home).join(".config").join("keyforge")
}

/// `kf clone <url> --json --dry-run --no-vault-match --dest <dest>` — the clone
/// plan preview for the wizard's review step (stacks/env are detected only after
/// a real clone, per Phase 3).
#[tauri::command]
pub async fn clone_dry_run(repo_url: String, dest: String) -> Result<Value, String> {
    run_kf_async(
        vec![
            "clone".into(),
            repo_url,
            "--json".into(),
            "--dry-run".into(),
            "--no-vault-match".into(),
            "--dest".into(),
            dest,
        ],
        None,
    )
    .await
}

/// `kf clone <url> --json --no-vault-match --dest <dest> [--no-install]`.
/// Returns the required env var names as `unresolvedEnvVars` for the GUI to
/// resolve via the daemon and write with `write_env`.
#[tauri::command]
pub async fn clone_repo(repo_url: String, dest: String, install: bool) -> Result<Value, String> {
    let mut args = vec![
        "clone".into(),
        repo_url,
        "--json".into(),
        "--no-vault-match".into(),
        "--dest".into(),
        dest,
    ];
    if !install {
        args.push("--no-install".into());
    }
    run_kf_async(args, None).await
}

/// `kf run <path> --json --no-vault-match [--no-install]`.
#[tauri::command]
pub async fn run_setup(path: String, install: bool) -> Result<Value, String> {
    let mut args = vec!["run".into(), path, "--json".into(), "--no-vault-match".into()];
    if !install {
        args.push("--no-install".into());
    }
    run_kf_async(args, None).await
}

/// `kf write-env --json` with the resolved name→value map written to STDIN
/// (never argv — Security 6). `vars` is `[{ name, value }]` from the frontend.
#[tauri::command]
pub async fn write_env(project_dir: String, vars: Value) -> Result<Value, String> {
    let payload = serde_json::json!({ "projectDir": project_dir, "vars": vars }).to_string();
    run_kf_async(vec!["write-env".into(), "--json".into()], Some(payload)).await
}

/// A trivial round-trip check the placeholder UI uses to confirm the bridge works.
#[tauri::command]
pub fn cli_version() -> Result<Value, String> {
    // `kf --version` prints a bare version string, not JSON — wrap it.
    let inv = resolve_cli();
    let mut full = inv.base_args.clone();
    full.push("--version".into());
    let output = Command::new(&inv.program)
        .args(&full)
        .output()
        .map_err(|e| format!("failed to launch the KeyForge CLI ({}): {e}", inv.program))?;
    let version = String::from_utf8_lossy(&output.stdout).trim().to_string();
    Ok(serde_json::json!({ "version": version }))
}
