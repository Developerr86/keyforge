// Clipboard polling for repo-URL detection (Phase 4 §8.2 / Step 6).
//
// Polls the system clipboard a couple of times a second; when a NEW value looks
// like a GitHub/GitLab/Bitbucket repo URL, emits a `clipboard-repo-url` event to
// the frontend (debounced — the same clipboard text won't re-fire). The frontend
// decides whether to surface the banner based on the user's monitoring setting.

use std::time::Duration;
use tauri::{AppHandle, Emitter};

/// Spawn the polling thread. Lives for the app's lifetime.
pub fn start_clipboard_watch(app: AppHandle) {
    std::thread::spawn(move || {
        let mut clipboard = match arboard::Clipboard::new() {
            Ok(c) => c,
            Err(_) => return, // no clipboard access — silently disable the feature
        };
        let mut last = String::new();
        loop {
            std::thread::sleep(Duration::from_millis(1500));
            let text = match clipboard.get_text() {
                Ok(t) => t,
                Err(_) => continue,
            };
            if text == last {
                continue; // debounce identical clipboard content
            }
            last = text.clone();
            if let Some(url) = detect_repo_url(&text) {
                let _ = app.emit("clipboard-repo-url", url);
            }
        }
    });
}

/// Cheap, dependency-free check for a clone-able repo URL.
fn detect_repo_url(s: &str) -> Option<String> {
    let t = s.trim();
    if t.is_empty() || t.len() > 300 || t.chars().any(char::is_whitespace) {
        return None;
    }
    let lower = t.to_lowercase();
    let hosts = ["github.com/", "gitlab.com/", "bitbucket.org/"];
    let scheme_ok =
        t.starts_with("https://") || t.starts_with("http://") || t.starts_with("git@");
    if scheme_ok && hosts.iter().any(|h| lower.contains(h)) {
        Some(t.to_string())
    } else {
        None
    }
}
