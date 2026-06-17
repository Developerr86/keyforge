// Recent-clones history for the Dashboard (Phase 4 §8.2 / Step 6).
//
// Stored as plain JSON at ~/.config/keyforge/gui-history.json — NEVER in the
// vault. Security 5: the entry type has no `value`/secret field at all, so it is
// structurally impossible to serialize a secret into this file. The frontend
// supplies the timestamp (JS owns the clock; Rust stays time-crate-free).

use std::fs;
use std::path::PathBuf;
use serde::{Deserialize, Serialize};

/// A clone-history record. No secret fields by construction (Security 5).
#[derive(Serialize, Deserialize, Clone)]
pub struct CloneHistoryEntry {
    pub repo_url: String,
    pub dest: String,
    pub timestamp: String,
    /// "success" | "failure".
    pub outcome: String,
}

const MAX_ENTRIES: usize = 50;

fn history_path() -> PathBuf {
    let dir = match std::env::var("KEYFORGE_CONFIG_DIR") {
        Ok(d) if !d.trim().is_empty() => PathBuf::from(d),
        _ => {
            let home = std::env::var("HOME")
                .or_else(|_| std::env::var("USERPROFILE"))
                .unwrap_or_else(|_| ".".into());
            PathBuf::from(home).join(".config").join("keyforge")
        }
    };
    dir.join("gui-history.json")
}

fn read_all() -> Vec<CloneHistoryEntry> {
    match fs::read_to_string(history_path()) {
        Ok(raw) => serde_json::from_str(&raw).unwrap_or_default(),
        Err(_) => Vec::new(),
    }
}

#[tauri::command]
pub fn get_clone_history() -> Vec<CloneHistoryEntry> {
    read_all()
}

/// Prepend a record (most recent first), cap the list, and persist.
#[tauri::command]
pub fn record_clone(
    repo_url: String,
    dest: String,
    timestamp: String,
    outcome: String,
) -> Result<(), String> {
    let mut all = read_all();
    all.insert(
        0,
        CloneHistoryEntry { repo_url, dest, timestamp, outcome },
    );
    all.truncate(MAX_ENTRIES);
    let path = history_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let json = serde_json::to_string_pretty(&all).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| format!("failed to write history: {e}"))
}
