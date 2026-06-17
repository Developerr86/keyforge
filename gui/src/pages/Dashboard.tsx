// Dashboard (Phase 4 §8.2): vault health summary, recent clones, clipboard
// banner, and the primary "Clone a repo" action.

import { useEffect, useState } from 'react';
import { vaultList } from '../api/vault';
import { getCloneHistory, type HistoryEntry } from '../api/history';
import type { DaemonEntryView, VaultCategory } from '../types';
import { ClipboardBanner } from '../components/ClipboardBanner';

const CATEGORIES: VaultCategory[] = ['api-keys', 'urls', 'ids', 'config', 'paths'];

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

  const counts = CATEGORIES.map((c) => ({
    category: c,
    n: entries.filter((e) => e.category === c).length,
  }));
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
            <div className="stat-row">
              <div className="stat">
                <div className="stat-n">{entries.length}</div>
                <div className="stat-l">total entries</div>
              </div>
              {counts.map((c) => (
                <div className="stat" key={c.category}>
                  <div className="stat-n">{c.n}</div>
                  <div className="stat-l">{c.category}</div>
                </div>
              ))}
            </div>
            {needCheck > 0 && (
              <p className="muted">
                {needCheck} API key{needCheck === 1 ? '' : 's'} ha
                {needCheck === 1 ? 's' : 've'} never been validated — check them in the Vault.
              </p>
            )}
          </>
        )}
      </section>

      <section className="card">
        <h2>Recent clones</h2>
        {history.length === 0 ? (
          <p className="muted">No clones yet. Clone a repo to get started.</p>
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
