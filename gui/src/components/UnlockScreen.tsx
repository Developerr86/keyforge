// The Unlock Screen (Phase 4 §8.1). Shown before everything else. Spawns the
// daemon and unlocks the vault; on first run it creates the vault instead.

import { useEffect, useRef, useState } from 'react';
import { unlockVault, vaultExists } from '../api/vault';
import type { DaemonError } from '../api/vault';
import type { DaemonStatus } from '../types';

export function UnlockScreen({ onUnlocked }: { onUnlocked: (s: DaemonStatus) => void }) {
  const [firstRun, setFirstRun] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    vaultExists()
      .then((exists) => setFirstRun(!exists))
      .catch(() => setFirstRun(false));
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, [firstRun]);

  async function attempt(pw: string) {
    setBusy(true);
    setError(null);
    try {
      const status = await unlockVault(pw);
      onUnlocked(status);
    } catch (e) {
      const err = e as DaemonError;
      setError(
        err?.code === 'VAULT_LOCK'
          ? 'Wrong master password.'
          : err?.message ?? 'Could not start the vault daemon.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (firstRun && password !== confirm) {
      setError("Passwords don't match.");
      return;
    }
    await attempt(password);
  }

  if (firstRun === null) {
    return (
      <div className="unlock-wrap">
        <div className="unlock-card muted">Checking your vault…</div>
      </div>
    );
  }

  return (
    <div className="unlock-wrap">
      <form className="unlock-card" onSubmit={submit}>
        <div className="unlock-logo">🔑</div>
        <h1>KeyForge</h1>
        <p className="muted">
          {firstRun
            ? 'Create a master password to protect your vault.'
            : 'Enter your master password to unlock your vault.'}
        </p>

        <input
          ref={inputRef}
          type="password"
          className="field"
          placeholder={firstRun ? 'New master password' : 'Master password'}
          value={password}
          autoComplete="off"
          onChange={(e) => setPassword(e.target.value)}
          disabled={busy}
        />
        {firstRun && (
          <input
            type="password"
            className="field"
            placeholder="Confirm password"
            value={confirm}
            autoComplete="off"
            onChange={(e) => setConfirm(e.target.value)}
            disabled={busy}
          />
        )}

        {error && <div className="inline-error">{error}</div>}

        <button type="submit" className="btn primary full" disabled={busy}>
          {busy ? 'Unlocking…' : firstRun ? 'Create vault' : 'Unlock'}
        </button>

        {firstRun && (
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => attempt('')}
            title="Encrypt with a key derived from this machine instead of a password"
          >
            Skip — use machine-key encryption only
          </button>
        )}
      </form>
    </div>
  );
}
