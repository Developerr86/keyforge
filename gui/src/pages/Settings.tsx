// Settings (Phase 4 §8.5): open-in preference, clipboard toggle, theme, re-lock,
// and a daemon status indicator. Settings persist via the WebView's localStorage
// (not the vault — they're not secrets).

import { useSettings } from '../state/settings';
import type { DaemonStatus, GuiOpenTarget, GuiSettings } from '../types';

export function Settings({ status, onRelock }: { status: DaemonStatus; onRelock: () => void }) {
  const { settings, setSettings } = useSettings();

  return (
    <div className="page">
      <h1>Settings</h1>

      <section className="card">
        <h2>Preferences</h2>
        <label className="row">
          <span>Open projects in</span>
          <select
            value={settings.defaultOpen}
            onChange={(e) => setSettings({ defaultOpen: e.target.value as GuiOpenTarget })}
          >
            <option value="vscode">VS Code</option>
            <option value="folder">File manager</option>
            <option value="none">Nothing</option>
          </select>
        </label>
        <label className="row">
          <span>Watch clipboard for repo URLs</span>
          <input
            type="checkbox"
            checked={settings.clipboardMonitoring}
            onChange={(e) => setSettings({ clipboardMonitoring: e.target.checked })}
          />
        </label>
        <label className="row">
          <span>Theme</span>
          <select
            value={settings.theme}
            onChange={(e) => setSettings({ theme: e.target.value as GuiSettings['theme'] })}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="system">System</option>
          </select>
        </label>
      </section>

      <section className="card">
        <h2>Vault</h2>
        <button className="btn danger" onClick={onRelock}>
          Re-lock vault
        </button>
        <p className="muted">
          Stops the daemon and returns to the unlock screen — without closing the app.
        </p>
      </section>

      <section className="card">
        <h2>Daemon</h2>
        <div className="kv">
          <span>Status</span>
          <span className={status.running ? 'good' : 'muted'}>
            {status.running ? 'running' : 'stopped'}
          </span>
        </div>
        <div className="kv">
          <span>PID</span>
          <span>{status.pid ?? '—'}</span>
        </div>
        <div className="kv">
          <span>Socket</span>
          <code className="mono small">{status.socket ?? '—'}</code>
        </div>
      </section>
    </div>
  );
}
