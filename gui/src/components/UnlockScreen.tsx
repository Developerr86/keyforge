// The Unlock Screen (Phase 4 §8.1). Shown before everything else. Spawns the
// daemon and unlocks the vault; on first run it creates the vault instead.

import { useEffect, useRef, useState } from 'react';
import { unlockVault, vaultExists, isMasterPasswordSet, changeMasterPassword, vaultReset } from '../api/vault';
import type { DaemonError } from '../api/vault';
import type { DaemonStatus } from '../types';
import { Key } from 'lucide-react';

export function UnlockScreen({ onUnlocked }: { onUnlocked: (s: DaemonStatus) => void }) {
  const [mode, setMode] = useState<'checking' | 'unlock' | 'create' | 'set-password'>('checking');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [shake, setShake] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    Promise.all([vaultExists(), isMasterPasswordSet()])
      .then(([exists, isSet]) => {
        if (!exists) {
          setMode('create');
        } else if (!isSet) {
          // Auto-unlock with machine key. If it fails, fallback to unlock screen so they can reset.
          unlockVault('')
            .then((status) => {
              setIsUnlocked(true);
              setTimeout(() => {
                onUnlocked(status);
              }, 1100);
            })
            .catch((e) => {
              const err = e as DaemonError;
              setError(err?.message ?? 'Machine key mismatch. Could not unlock vault.');
              setMode('unlock');
            });
        } else {
          setMode('unlock');
        }
      })
      .catch(() => setMode('create'));
  }, []);

  useEffect(() => {
    if (mode !== 'checking') {
      inputRef.current?.focus();
    }
  }, [mode]);

  async function attempt(pw: string) {
    setBusy(true);
    setError(null);
    try {
      let status: DaemonStatus;
      if (mode === 'set-password') {
        // Unlock using machine key first, then change password.
        status = await unlockVault('');
        await changeMasterPassword(pw);
      } else {
        status = await unlockVault(pw);
      }
      setIsUnlocked(true);
      setTimeout(() => {
        onUnlocked(status);
      }, 1100);
    } catch (e) {
      const err = e as DaemonError;
      setError(
        err?.code === 'VAULT_LOCK'
          ? 'Wrong master password.'
          : err?.message ?? 'Could not start the vault daemon.',
      );
      setBusy(false);
      setShake(true);
      setTimeout(() => setShake(false), 400);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if ((mode === 'create' || mode === 'set-password') && password !== confirm) {
      if (password === '') {
        // "Skip" button handling
        await attempt('');
        return;
      }
      setError("Passwords don't match.");
      return;
    }
    await attempt(password);
  }

  async function handleReset() {
    if (!window.confirm('Are you sure you want to reset your vault? This will permanently delete all stored keys and cannot be undone.')) {
      return;
    }
    try {
      await vaultReset();
      setMode('create');
      setPassword('');
      setConfirm('');
      setError(null);
    } catch (e: any) {
      setError(e.message || 'Failed to reset vault');
    }
  }

  if (mode === 'checking') {
    return (
      <div className="unlock-wrap">
        <div className="unlock-card muted">Checking your vault…</div>
      </div>
    );
  }

  return (
    <div className={`unlock-wrap ${isUnlocked ? 'slide-up' : ''}`}>
      <div className={`lock-container ${shake ? 'shake' : ''}`}>
        <div className={`shackle-container ${isUnlocked ? 'unlocked' : ''}`}>
          <svg width="280" height="280" viewBox="0 0 280 280" className="shackle-svg">
            <defs>
              <linearGradient id="chrome-grad" x1="20%" y1="0%" x2="80%" y2="100%">
                <stop offset="0%" stopColor="#e0e0e0" />
                <stop offset="15%" stopColor="#ffffff" />
                <stop offset="35%" stopColor="#7a7a7a" />
                <stop offset="45%" stopColor="#333333" />
                <stop offset="55%" stopColor="#8c8c8c" />
                <stop offset="75%" stopColor="#ffffff" />
                <stop offset="100%" stopColor="#666666" />
              </linearGradient>

              <filter id="shackle-shadow" x="-30%" y="-30%" width="160%" height="160%">
                <feDropShadow dx="0" dy="12" stdDeviation="10" floodOpacity="0.5" />
              </filter>

              <filter id="blur-hi">
                <feGaussianBlur stdDeviation="4" />
              </filter>
              <filter id="blur-lo">
                <feGaussianBlur stdDeviation="2" />
              </filter>
            </defs>

            <path
              d="
                M 30,280
                L 30,130
                A 110,110 0 0,1 250,130
                L 250,270
                L 242,270 L 242,274 L 250,274 L 250,280
                L 212,280
                L 212,274 L 220,274 L 220,270 L 212,270
                L 212,130
                A 72,72 0 0,0 68,130
                L 68,210
                L 52,225
                L 68,240
                L 68,280
                Z
              "
              fill="url(#chrome-grad)"
              filter="url(#shackle-shadow)"
            />

            <path 
              d="M 49,280 L 49,130 A 91,91 0 0,1 231,130 L 231,280"
              fill="none" stroke="#ffffff" strokeWidth="8" opacity="0.6" filter="url(#blur-hi)" 
            />
            
            <path 
              d="M 31,280 L 31,130 A 109,109 0 0,1 249,130 L 249,280"
              fill="none" stroke="#ffffff" strokeWidth="1.5" opacity="0.8" 
            />

            <path 
              d="M 67,280 L 67,130 A 73,73 0 0,1 213,130 L 213,280"
              fill="none" stroke="#000000" strokeWidth="4" opacity="0.4" filter="url(#blur-lo)" 
            />
          </svg>
        </div>

        <form className="unlock-card" onSubmit={submit}>
          <div className="unlock-logo"><Key size={32} /></div>
          <h1>KeyForge</h1>
          <p className="muted">
            {mode === 'create'
              ? 'Create a master password to protect your vault.'
              : mode === 'set-password'
              ? 'Set a master password to protect your vault.'
              : 'Enter your master password to unlock your vault.'}
          </p>

          <input
            ref={inputRef}
            type="password"
            className="field"
            placeholder={mode !== 'unlock' ? 'New master password' : 'Master password'}
            value={password}
            autoComplete="off"
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
          />
          {mode !== 'unlock' && (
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
            {busy ? 'Unlocking…' : mode === 'create' ? 'Create vault' : mode === 'set-password' ? 'Set password' : 'Unlock'}
          </button>

          {mode === 'create' && (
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

          {mode === 'unlock' && (
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={handleReset}
              title="Permanently delete the vault and start over"
            >
              Forgot password? Reset vault
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
