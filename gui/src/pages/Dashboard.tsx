// Dashboard (Phase 4 §8.2): vault health summary, recent clones, clipboard
// banner, and the primary "Clone a repo" action.

import { useEffect, useState } from 'react';
import { vaultList } from '../api/vault';
import { getCloneHistory, type HistoryEntry } from '../api/history';
import type { DaemonEntryView, VaultCategory } from '../types';
import { ClipboardBanner } from '../components/ClipboardBanner';
import { Key, Link, User, Settings, FolderOpen } from 'lucide-react';

const CATEGORIES: { id: VaultCategory; icon: React.ReactNode }[] = [
  { id: 'api-keys', icon: <Key size={16} /> },
  { id: 'urls', icon: <Link size={16} /> },
  { id: 'ids', icon: <User size={16} /> },
  { id: 'config', icon: <Settings size={16} /> },
  { id: 'paths', icon: <FolderOpen size={16} /> },
];

export function Dashboard({ onClone }: { onClone: (url?: string) => void }) {
  const [entries, setEntries] = useState<DaemonEntryView[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([vaultList(), getCloneHistory()])
      .then(([e, h]) => {
        setEntries(e);
        setHistory(h);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const needCheck = entries.filter((e) => e.category === 'api-keys' && e.isValid === null).length;

  return (
    <div className="page">
      <div className="page-head">
        <h1>Dashboard</h1>
        <button className="btn primary" onClick={() => onClone()}>
          Clone a repo
        </button>
      </div>

      <ClipboardBanner onClone={onClone} />

      <section className="card">
        <h2>Vault health</h2>
        {loading ? (
          <p className="muted">Loading…</p>
        ) : (
          <>
            <div className="vault-health-content">
              <div className="hero-stat">
                <div className="hero-stat-n">{entries.length}</div>
                <div className="hero-stat-l">Total Entries</div>
              </div>
              <div className="stat-divider" />
              <div className="stat-tiles">
                {CATEGORIES.map((c) => {
                  const count = entries.filter((e) => e.category === c.id).length;
                  return (
                    <div 
                      className="stat-tile" 
                      key={c.id} 
                    >
                      <div className="stat-tile-top">
                        <span className="stat-tile-icon">{c.icon}</span>
                        <span className="stat-tile-n">{count}</span>
                      </div>
                      <div className="stat-tile-l">{c.id}</div>
                    </div>
                  );
                })}
              </div>
            </div>
            {needCheck > 0 && (
              <p className="muted">
                {needCheck} API key{needCheck === 1 ? '' : 's'} ha{needCheck === 1 ? 's' : 've'} never been validated — check them in the Vault.
              </p>
            )}
          </>
        )}
      </section>

      <section className="card">
        <h2>Recent clones</h2>
        {history.length === 0 ? (
          <div className="empty-state">
            <button className="btn ghost" onClick={() => onClone()}>
              Clone a repo to get started
            </button>
          </div>
        ) : (
          <ul className="history">
            {history.slice(0, 8).map((h, i) => (
              <li key={i} className="history-row">
                <span className={`dot ${h.outcome === 'success' ? 'good' : 'bad'}`} />
                <span className="ellipsis">{h.repo_url}</span>
                <span className="muted small">{new Date(h.timestamp).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
