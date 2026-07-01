// The KeyForge GUI's Rust shell.
//
// It is a BRIDGE, not a brain (Rule 1): it spawns `kf` subprocesses (cli_bridge)
// or speaks the daemon socket protocol (daemon_client / daemon_lifecycle). No
// detection, classification, encryption, or validation logic lives here — that is
// all in the CLI's Core Engine + Vault.

mod cli_bridge;
mod clipboard;
pub mod daemon_client; // pub so the integration test can drive it against a real daemon
mod daemon_lifecycle;
mod history;

use daemon_lifecycle::DaemonState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(DaemonState::default())
        .setup(|app| {
            // Start the clipboard watcher for the repo-URL banner (§8.2).
            clipboard::start_clipboard_watch(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // §6A — one-shot kf subprocess (no vault)
            cli_bridge::detect_stacks,
            cli_bridge::cli_version,
            cli_bridge::vault_exists,
            cli_bridge::is_master_password_set,
            cli_bridge::clone_dry_run,
            cli_bridge::clone_repo,
            cli_bridge::run_setup,
            cli_bridge::write_env,
            cli_bridge::vault_reset,
            cli_bridge::run_gh_cmd,
            cli_bridge::clone_repo_stream,
            // §6B — daemon socket (vault)
            daemon_lifecycle::unlock_vault,
            daemon_lifecycle::daemon_status,
            daemon_lifecycle::relock_vault,
            daemon_lifecycle::vault_list,
            daemon_lifecycle::vault_get,
            daemon_lifecycle::vault_show,
            daemon_lifecycle::vault_add,
            daemon_lifecycle::vault_update,
            daemon_lifecycle::vault_delete,
            daemon_lifecycle::vault_set_default,
            daemon_lifecycle::vault_match_env_vars,
            daemon_lifecycle::vault_validate,
            daemon_lifecycle::vault_classify,
            daemon_lifecycle::vault_change_master_password,
            daemon_lifecycle::vault_disable_master_password,
            daemon_lifecycle::vault_scan_env,
            // recent-clones history (no secrets)
            history::get_clone_history,
            history::record_clone,
        ])
        .build(tauri::generate_context!())
        .expect("error while building the KeyForge GUI")
        .run(|app_handle, event| {
            // A vault must not stay unlocked after the GUI closes (Security 7):
            // tear the daemon down on exit.
            if let tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit = event {
                daemon_lifecycle::shutdown(app_handle.state::<DaemonState>().inner());
            }
        });
}
