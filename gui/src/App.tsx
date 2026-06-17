// Top-level app shell: gate everything behind the Unlock Screen, then show the
// navigation + pages. "Unlock once per launch" — once the daemon is unlocked we
// keep it for the app's lifetime (Phase 4 §3).

import { useEffect, useState } from 'react';
import { daemonStatus, relockVault } from './api/vault';
import type { DaemonStatus } from './types';
import { UnlockScreen } from './components/UnlockScreen';
import { Dashboard } from './pages/Dashboard';
import { CloneWizard } from './pages/CloneWizard';
import { VaultManager } from './pages/VaultManager';
import { Settings } from './pages/Settings';
import { Profiles } from './pages/Profiles';
import { useSettings } from './state/settings';

export type Page = 'dashboard' | 'clone' | 'vault' | 'settings' | 'profiles';

const NAV: { id: Page; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: '◧' },
  { id: 'clone', label: 'Clone', icon: '⤓' },
  { id: 'vault', label: 'Vault', icon: '🔑' },
  { id: 'profiles', label: 'Profiles', icon: '◔' },
  { id: 'settings', label: 'Settings', icon: '⚙' },
];

export default function App() {
  const [status, setStatus] = useState<DaemonStatus | null>(null);
  const [page, setPage] = useState<Page>('dashboard');
  const [clonePrefill, setClonePrefill] = useState<string | undefined>(undefined);
  const { settings } = useSettings();

  // Apply theme to the document.
  useEffect(() => {
    const resolved =
      settings.theme === 'system'
        ? window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark'
        : settings.theme;
    document.documentElement.dataset.theme = resolved;
  }, [settings.theme]);

  // On launch, a daemon might already be running (dev hot-reload); reflect that.
  useEffect(() => {
    daemonStatus()
      .then((s) => {
        if (s.running) setStatus(s);
      })
      .catch(() => {});
  }, []);

  function goClone(prefillUrl?: string) {
    setClonePrefill(prefillUrl);
    setPage('clone');
  }

  async function relock() {
    await relockVault().catch(() => {});
    setStatus(null);
    setPage('dashboard');
  }

  if (!status?.running) {
    return <UnlockScreen onUnlocked={setStatus} />;
  }

  return (
    <div className="shell">
      <nav className="nav">
        <div className="nav-brand">KeyForge</div>
        {NAV.map((n) => (
          <button
            key={n.id}
            className={`nav-item${page === n.id ? ' active' : ''}`}
            onClick={() => setPage(n.id)}
          >
            <span className="nav-icon">{n.icon}</span>
            {n.label}
          </button>
        ))}
        <div className="nav-spacer" />
        <div className="nav-status" title={status.socket ?? ''}>
          <span className="dot good" /> vault unlocked
        </div>
      </nav>
      <main className="content">
        {page === 'dashboard' && <Dashboard onClone={goClone} />}
        {page === 'clone' && <CloneWizard prefillUrl={clonePrefill} onDone={() => setPage('dashboard')} />}
        {page === 'vault' && <VaultManager />}
        {page === 'profiles' && <Profiles />}
        {page === 'settings' && <Settings status={status} onRelock={relock} />}
      </main>
    </div>
  );
}
