// Top-level app shell: gate everything behind the Unlock Screen, then show the
// navigation + pages. "Unlock once per launch" — once the daemon is unlocked we
// keep it for the app's lifetime (Phase 4 §3).

import { useEffect, useState } from 'react';
import { daemonStatus, relockVault } from './api/vault';
import type { DaemonStatus } from './types';
import { UnlockScreen } from './components/UnlockScreen';
import { TitleBar } from './components/TitleBar';
import { Dashboard } from './pages/Dashboard';
import { CloneWizard } from './pages/CloneWizard';
import { VaultManager } from './pages/VaultManager';
import { Settings } from './pages/Settings';
import { useSettings } from './state/settings';

import { LayoutDashboard, Download, Key, Settings as SettingsIcon, Lock } from 'lucide-react';

export type Page = 'dashboard' | 'clone' | 'vault' | 'settings';

const NAV: { id: Page; label: string; icon: React.ReactNode }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard size={18} /> },
  { id: 'clone', label: 'Clone', icon: <Download size={18} /> },
  { id: 'vault', label: 'Vault', icon: <Key size={18} /> },
  { id: 'settings', label: 'Settings', icon: <SettingsIcon size={18} /> },
];

export default function App() {
  const [status, setStatus] = useState<DaemonStatus | null>(null);
  const [page, setPage] = useState<Page>('dashboard');
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [clonePrefill, setClonePrefill] = useState<string | undefined>(undefined);
  const { settings } = useSettings();

  function handleNavigate(p: Page) {
    if (p === page || isFadingOut) return;
    setIsFadingOut(true);
    setTimeout(() => {
      setPage(p);
      setIsFadingOut(false);
    }, 150);
  }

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
    handleNavigate('clone');
  }

  async function relock() {
    await relockVault().catch(() => {});
    setStatus(null);
    setPage('dashboard');
  }

  if (!status?.running) {
    return (
      <div className="window-frame">
        <TitleBar />
        <div className="window-body">
          <UnlockScreen onUnlocked={setStatus} />
        </div>
      </div>
    );
  }

  return (
    <div className="window-frame">
      <TitleBar />
      <div className="window-body">
        <div className="shell">
          <nav className="nav">
            <div className="nav-brand">KeyForge</div>
            {NAV.map((n) => (
              <button
                key={n.id}
                className={`nav-item${page === n.id ? ' active' : ''}`}
                onClick={() => handleNavigate(n.id)}
              >
                <span className="nav-icon">{n.icon}</span>
                {n.label}
              </button>
            ))}
            <div className="nav-spacer" />
            <div className="nav-status" title={status.socket ?? ''}>
              <div><span className="dot good" /> vault unlocked</div>
              <button 
                onClick={relock} 
                title="Relock Vault" 
                style={{ 
                  background: 'rgba(220, 53, 69, 0.8)', 
                  color: 'white', 
                  border: 'none', 
                  borderRadius: '4px', 
                  padding: '2px 6px', 
                  fontSize: '10px',
                  cursor: 'pointer',
                  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}>
                <Lock size={10} /> Relock
              </button>
            </div>
          </nav>
          <main className="content">
            <div className={`page-transition-wrapper ${isFadingOut ? 'fade-out' : 'fade-in'}`}>
              {page === 'dashboard' && <Dashboard onClone={goClone} />}
              {page === 'clone' && <CloneWizard prefillUrl={clonePrefill} onDone={() => handleNavigate('dashboard')} />}
              {page === 'vault' && <VaultManager />}
              {page === 'settings' && <Settings status={status} onRelock={relock} />}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
