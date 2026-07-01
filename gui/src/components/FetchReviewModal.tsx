import { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { vaultAdd, type DaemonError } from '../api/vault';
import type { DaemonScanEnvView, NewVaultEntry, VaultCategory } from '../types';

const CATEGORIES: VaultCategory[] = ['api-keys', 'urls', 'ids', 'config', 'paths'];
const DEFAULT_IMPORT: Record<VaultCategory, boolean> = {
  'api-keys': true,
  urls: true,
  ids: true,
  config: false,
  paths: false,
};

export function FetchReviewModal({
  scannedVars,
  onClose,
  onImported,
}: {
  scannedVars: DaemonScanEnvView[];
  onClose: () => void;
  onImported: () => Promise<void>;
}) {
  const [selectedNames, setSelectedNames] = useState<Set<string>>(() => {
    const selected = new Set<string>();
    for (const v of scannedVars) {
      if (DEFAULT_IMPORT[v.category] && !v.alreadyInVault) {
        selected.add(v.name);
      }
    }
    return selected;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const byCategory = useMemo(() => {
    const map = new Map<VaultCategory, DaemonScanEnvView[]>();
    for (const cat of CATEGORIES) map.set(cat, []);
    for (const v of scannedVars) {
      map.get(v.category)!.push(v);
    }
    return map;
  }, [scannedVars]);

  function toggle(name: string) {
    const next = new Set(selectedNames);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    setSelectedNames(next);
  }

  function displayValue(v: DaemonScanEnvView): string {
    if (v.isSecret) return '••••••••••••••••';
    const s = v.value.replace(/\s+/g, ' ');
    return s.length > 32 ? s.slice(0, 31) + '…' : s;
  }

  async function importSelected() {
    setBusy(true);
    setError(null);
    try {
      const toImport = scannedVars.filter((v) => selectedNames.has(v.name));
      for (const row of toImport) {
        const entry: NewVaultEntry = {
          category: row.category,
          type: row.type,
          name: null,
          envVarName: row.name,
          value: row.value,
          provider: null, // We don't have provider exposed in DaemonScanEnvView, or we could add it. But for now null is fine or we can omit it if classify returns provider? Wait, classify doesn't return provider in DaemonScanEnvView.
          isDefault: false,
          isMachineLocal: row.isMachineLocal,
          lastValidated: null,
          isValid: null,
          tags: [],
        };
        await vaultAdd(entry);
      }
      await onImported();
    } catch (e) {
      setError((e as DaemonError)?.message ?? 'Import failed');
      setBusy(false);
    }
  }

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ width: 600, maxWidth: '90vw', maxHeight: '80vh', display: 'flex', flexDirection: 'column' }} onClick={(e) => e.stopPropagation()}>
        <div className="detail-head">
          <h2>Import from directory</h2>
          <button className="link" onClick={onClose} disabled={busy}>
            Close
          </button>
        </div>

        <div className="content" style={{ padding: '0 0 16px', overflow: 'auto', flex: 1 }}>
          {scannedVars.length === 0 ? (
            <p className="muted">No variables found in the selected directory.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {CATEGORIES.map((cat) => {
                const list = byCategory.get(cat)!;
                if (list.length === 0) return null;
                return (
                  <div key={cat}>
                    <h3 style={{ margin: '0 0 8px', fontSize: '14px', textTransform: 'uppercase', color: 'var(--muted)' }}>
                      {cat} ({list.length})
                    </h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {list.map((v) => (
                        <label key={v.name} style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={selectedNames.has(v.name)}
                            onChange={() => toggle(v.name)}
                            disabled={busy}
                          />
                          <div style={{ flex: 1, display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                            <span style={{ fontWeight: 600 }}>{v.name}</span>
                            <span className="muted" style={{ fontSize: '12px', alignSelf: 'center' }}>
                              {v.type}
                            </span>
                          </div>
                          <div className="mono muted small" style={{ width: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'right' }}>
                            {displayValue(v)}
                          </div>
                          {v.alreadyInVault && (
                            <span className="bad small" style={{ width: '60px', textAlign: 'right', fontWeight: 600 }}>
                              In Vault
                            </span>
                          )}
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {error && <div className="inline-error">{error}</div>}

        <div className="detail-actions" style={{ marginTop: '16px', justifyContent: 'space-between' }}>
          <div className="muted small" style={{ alignSelf: 'center' }}>
            {selectedNames.size} of {scannedVars.length} selected
          </div>
          <button className="btn primary" onClick={importSelected} disabled={busy || selectedNames.size === 0}>
            {busy ? 'Importing…' : 'Import selected'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
