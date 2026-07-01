// Settings (Phase 4 §8.5): open-in preference, clipboard toggle, theme, re-lock,
// and a daemon status indicator. Settings persist via the WebView's localStorage
// (not the vault — they're not secrets).

import { useState } from 'react';
import { useSettings } from '../state/settings';
import type { DaemonStatus, GuiOpenTarget, GuiSettings } from '../types';
import { CustomSelect } from '../components/CustomSelect';
import { changeMasterPassword, disableMasterPassword, isMasterPasswordSet } from '../api/vault';

export function Settings({ status, onRelock }: { status: DaemonStatus; onRelock: () => void }) {
  const { settings, setSettings } = useSettings();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);

  // Check if password is set when component mounts
  useState(() => {
    isMasterPasswordSet().then(setHasPassword).catch(() => {});
  });

  async function handlePasswordChange(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(false);

    if (newPassword !== confirmPassword) {
      setPwError("Passwords don't match.");
      return;
    }

    if (newPassword === '') {
      setPwError("Password cannot be empty.");
      return;
    }

    setBusy(true);
    try {
      await changeMasterPassword(newPassword);
      setPwSuccess(true);
      setNewPassword('');
      setConfirmPassword('');
      setHasPassword(true);
    } catch (err: any) {
      setPwError(err.message ?? "Failed to change master password.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisablePassword() {
    if (!window.confirm("Are you sure you want to disable the master password? Your vault will be encrypted with a machine key, meaning anyone with access to your OS account can read it.")) {
      return;
    }
    setPwError(null);
    setPwSuccess(false);
    setBusy(true);
    try {
      await disableMasterPassword();
      setPwSuccess(true);
      setHasPassword(false);
    } catch (err: any) {
      setPwError(err.message ?? "Failed to disable master password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <h1>Settings</h1>

      <section className="card">
        <h2>Preferences</h2>
        <label className="row">
          <span>Open projects in</span>
          <CustomSelect
            value={settings.defaultOpen}
            onChange={(val) => setSettings({ defaultOpen: val as GuiOpenTarget })}
            options={[
              { label: 'VS Code', value: 'vscode' },
              { label: 'File manager', value: 'folder' },
              { label: 'Nothing', value: 'none' }
            ]}
          />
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
          <CustomSelect
            value={settings.theme}
            onChange={(val) => setSettings({ theme: val as GuiSettings['theme'] })}
            options={[
              { label: 'Dark', value: 'dark' },
              { label: 'Light', value: 'light' },
              { label: 'System', value: 'system' }
            ]}
          />
        </label>
      </section>

      <section className="card">
        <h2>Vault</h2>
        <div className="kv" style={{ alignItems: 'flex-start' }}>
          <span>Master Password</span>
          <form className="change-pw-form" onSubmit={handlePasswordChange} style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <input
              type="password"
              className="field"
              placeholder="New master password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={busy}
            />
            <input
              type="password"
              className="field"
              placeholder="Confirm new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={busy}
            />
            {pwError && <div className="inline-error">{pwError}</div>}
            {pwSuccess && <div className="inline-ok">Password changed successfully.</div>}
            <div>
              <button type="submit" className="btn primary" disabled={busy || !newPassword}>
                {busy ? 'Saving…' : 'Change password'}
              </button>
              {hasPassword && (
                <button 
                  type="button" 
                  className="btn" 
                  style={{ marginLeft: '8px' }} 
                  disabled={busy} 
                  onClick={handleDisablePassword}
                >
                  Disable Master Password
                </button>
              )}
            </div>
          </form>
        </div>
        <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid rgba(0,0,0,0.1)' }}>
          <button className="btn danger" onClick={onRelock}>
            Re-lock vault
          </button>
          <p className="muted" style={{ marginTop: '8px' }}>
            Stops the daemon and returns to the unlock screen — without closing the app.
          </p>
        </div>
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
