// Vault Manager (Phase 4 §8.4). Browse by category, inspect/edit/validate/delete
// entries, reveal masked values on demand, and add new entries via the same
// classify-then-confirm flow as `kf add`. Everything routes through the daemon.

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  vaultAdd,
  vaultClassify,
  vaultDelete,
  vaultList,
  vaultSetDefault,
  vaultUpdate,
  vaultValidate,
  vaultScanEnv,
  type DaemonError,
} from '../api/vault';
import type {
  ClassificationResult,
  DaemonEntryView,
  NewVaultEntry,
  ValidationResult,
  VaultCategory,
  DaemonScanEnvView,
} from '../types';
import { MaskedValue } from '../components/MaskedValue';
import { ValidityBadge } from '../components/ValidityBadge';
import { CustomSelect } from '../components/CustomSelect';
import { FetchReviewModal } from '../components/FetchReviewModal';
import { open } from '@tauri-apps/plugin-dialog';

const CATEGORIES: VaultCategory[] = ['api-keys', 'urls', 'ids', 'config', 'paths'];
const VALIDATABLE = new Set(['openai', 'anthropic', 'github']);

export function VaultManager() {
  const [entries, setEntries] = useState<DaemonEntryView[]>([]);
  const [activeCat, setActiveCat] = useState<VaultCategory>('api-keys');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [validatingAll, setValidatingAll] = useState(false);
  const [scannedVars, setScannedVars] = useState<DaemonScanEnvView[] | null>(null);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    try {
      setEntries(await vaultList());
    } catch (e) {
      setError((e as DaemonError)?.message ?? 'Failed to load the vault');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  const visible = useMemo(
    () => entries.filter((e) => e.category === activeCat),
    [entries, activeCat],
  );
  const selected = entries.find((e) => e.id === selectedId) ?? null;

  async function validateAll() {
    setValidatingAll(true);
    setError(null);
    try {
      for (const e of entries.filter((x) => x.category === 'api-keys' && x.provider && VALIDATABLE.has(x.provider))) {
        await vaultValidate(e.id).catch(() => {});
        await refresh();
      }
    } finally {
      setValidatingAll(false);
    }
  }

  async function handleFetch() {
    try {
      const selectedPath = await open({
        directory: true,
        multiple: false,
        title: 'Select a project directory to scan',
      });
      if (!selectedPath || typeof selectedPath !== 'string') return;
      setFetching(true);
      setError(null);
      const res = await vaultScanEnv(selectedPath);
      if (res.classified.length === 0) {
        window.alert('No variables found in ' + selectedPath);
        return;
      }
      setScannedVars(res.classified);
    } catch (e) {
      setError((e as DaemonError)?.message ?? 'Fetch failed');
    } finally {
      setFetching(false);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Vault</h1>
        <div className="head-actions">
          {activeCat === 'api-keys' && (
            <button className="btn" onClick={validateAll} disabled={validatingAll || fetching}>
              {validatingAll ? 'Validating…' : 'Validate all'}
            </button>
          )}
          <button className="btn" onClick={handleFetch} disabled={fetching}>
            {fetching ? 'Scanning…' : 'Fetch from directory'}
          </button>
          <button className="btn primary" onClick={() => setAdding(true)}>
            Add entry
          </button>
        </div>
      </div>

      <div className="tabs">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            className={`tab${activeCat === c ? ' active' : ''}`}
            onClick={() => {
              setActiveCat(c);
              setSelectedId(null);
            }}
          >
            {c}
            <span className="tab-count">{entries.filter((e) => e.category === c).length}</span>
          </button>
        ))}
      </div>

      {error && <div className="inline-error">{error}</div>}

      <div className="vault-grid">
        <div className="card no-pad">
          {loading ? (
            <p className="muted pad">Loading…</p>
          ) : visible.length === 0 ? (
            <p className="muted pad">No {activeCat} entries yet.</p>
          ) : (
            <table className="vault-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Name</th>
                  <th>Env var</th>
                  {activeCat === 'api-keys' && <th>Validity</th>}
                </tr>
              </thead>
              <tbody>
                {visible.map((e) => (
                  <tr
                    key={e.id}
                    className={selectedId === e.id ? 'selected' : ''}
                    onClick={() => setSelectedId(e.id)}
                  >
                    <td>
                      {e.type}
                      {e.isDefault && <span className="star" title="default">★</span>}
                    </td>
                    <td>{e.name ?? <span className="muted">—</span>}</td>
                    <td className="mono small">{e.envVarName}</td>
                    {activeCat === 'api-keys' && (
                      <td>
                        <ValidityBadge valid={e.isValid} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {selected && (
          <DetailPanel
            entry={selected}
            onChanged={refresh}
            onClose={() => setSelectedId(null)}
            onError={setError}
          />
        )}
      </div>

      {adding && (
        <AddEntryModal
          onClose={() => setAdding(false)}
          onAdded={async () => {
            setAdding(false);
            await refresh();
          }}
        />
      )}

      {scannedVars && (
        <FetchReviewModal
          scannedVars={scannedVars}
          onClose={() => setScannedVars(null)}
          onImported={async () => {
            setScannedVars(null);
            await refresh();
          }}
        />
      )}
    </div>
  );
}

function DetailPanel({
  entry,
  onChanged,
  onClose,
  onError,
}: {
  entry: DaemonEntryView;
  onChanged: () => Promise<void>;
  onClose: () => void;
  onError: (m: string) => void;
}) {
  const [name, setName] = useState(entry.name ?? '');
  const [envVarName, setEnvVarName] = useState(entry.envVarName);
  const [tags, setTags] = useState(entry.tags.join(', '));
  const [busy, setBusy] = useState(false);
  const [validation, setValidation] = useState<ValidationResult | null>(null);

  // Reset the form when a different row is selected.
  useEffect(() => {
    setName(entry.name ?? '');
    setEnvVarName(entry.envVarName);
    setTags(entry.tags.join(', '));
    setValidation(null);
  }, [entry.id]);

  const canValidate = entry.category === 'api-keys' && !!entry.provider && VALIDATABLE.has(entry.provider);

  async function save() {
    setBusy(true);
    try {
      await vaultUpdate(entry.id, {
        name: name.trim() === '' ? null : name.trim(),
        envVarName: envVarName.trim() || entry.envVarName,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
      });
      await onChanged();
    } catch (e) {
      onError((e as DaemonError)?.message ?? 'Update failed');
    } finally {
      setBusy(false);
    }
  }

  async function doValidate() {
    setBusy(true);
    try {
      setValidation(await vaultValidate(entry.id));
      await onChanged();
    } catch (e) {
      onError((e as DaemonError)?.message ?? 'Validation failed');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete ${entry.envVarName}? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await vaultDelete(entry.id);
      onClose();
      await onChanged();
    } catch (e) {
      onError((e as DaemonError)?.message ?? 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  async function makeDefault() {
    setBusy(true);
    try {
      await vaultSetDefault(entry.type, entry.id);
      await onChanged();
    } catch (e) {
      onError((e as DaemonError)?.message ?? 'Could not set default');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card detail">
      <div className="detail-head">
        <h2>{entry.type}</h2>
        <button className="link" onClick={onClose}>
          Close
        </button>
      </div>

      <label className="fld">
        Value
        <MaskedValue entryId={entry.id} />
      </label>

      <label className="fld">
        Name
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="(unnamed)" />
      </label>
      <label className="fld">
        Env var name
        <input className="field" value={envVarName} onChange={(e) => setEnvVarName(e.target.value)} />
      </label>
      <label className="fld">
        Tags (comma-separated)
        <input className="field" value={tags} onChange={(e) => setTags(e.target.value)} />
      </label>

      {validation && (
        <div className={`inline-${validation.isValid ? 'ok' : 'error'}`}>
          {validation.isValid ? `Valid (${validation.latencyMs}ms)` : `Invalid — ${validation.reason}`}
        </div>
      )}

      <div className="detail-actions">
        <button className="btn primary" onClick={save} disabled={busy}>
          Save
        </button>
        {!entry.isDefault && (
          <button className="btn" onClick={makeDefault} disabled={busy}>
            Set default ★
          </button>
        )}
        {canValidate && (
          <button className="btn" onClick={doValidate} disabled={busy}>
            Validate
          </button>
        )}
        <button className="btn danger" onClick={remove} disabled={busy}>
          Delete
        </button>
      </div>
    </div>
  );
}

function AddEntryModal({ onClose, onAdded }: { onClose: () => void; onAdded: () => Promise<void> }) {
  const [value, setValue] = useState('');
  const [envVarName, setEnvVarName] = useState('');
  const [name, setName] = useState('');
  const [cls, setCls] = useState<ClassificationResult | null>(null);
  const [category, setCategory] = useState<VaultCategory>('api-keys');
  const [type, setType] = useState('custom');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function classify() {
    if (value.trim() === '' && envVarName.trim() === '') return;
    try {
      const r = await vaultClassify(envVarName, value);
      setCls(r);
      setCategory(r.category);
      setType(r.type);
    } catch (e) {
      setError((e as DaemonError)?.message ?? 'Classify failed');
    }
  }

  async function save() {
    if (value.trim() === '') {
      setError('A value is required.');
      return;
    }
    setBusy(true);
    setError(null);
    const entry: NewVaultEntry = {
      category,
      type: type.trim() || 'custom',
      name: name.trim() === '' ? null : name.trim(),
      envVarName: envVarName.trim() || type.toUpperCase().replace(/[^A-Z0-9]+/g, '_'),
      value,
      provider: cls?.provider ?? null,
      isDefault: false,
      isMachineLocal: cls?.isMachineLocal ?? category === 'paths',
      lastValidated: null,
      isValid: null,
      tags: [],
    };
    try {
      await vaultAdd(entry);
      await onAdded();
    } catch (e) {
      setError((e as DaemonError)?.message ?? 'Add failed');
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="detail-head">
          <h2>Add to vault</h2>
          <button className="link" onClick={onClose}>
            Close
          </button>
        </div>

        <label className="fld">
          Value (hidden)
          <input
            className="field"
            type="password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={classify}
            placeholder="Paste the secret / URL / id"
          />
        </label>
        <label className="fld">
          Env var name
          <input
            className="field"
            value={envVarName}
            onChange={(e) => setEnvVarName(e.target.value)}
            onBlur={classify}
            placeholder="e.g. OPENAI_API_KEY"
          />
        </label>

        {cls && (
          <div className="classify-note muted">
            Detected: <strong>{cls.category}</strong> · {cls.type}
            {cls.provider ? ` (${cls.provider})` : ''} — {cls.reasoning}
          </div>
        )}

        <div className="two-col">
          <label className="fld">
            Category
            <CustomSelect 
              value={category} 
              onChange={(val) => setCategory(val as VaultCategory)}
              options={CATEGORIES.map(c => ({ label: c, value: c }))}
            />
          </label>
          <label className="fld">
            Type
            <input className="field" value={type} onChange={(e) => setType(e.target.value)} />
          </label>
        </div>

        <label className="fld">
          Name (optional)
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="work, personal…" />
        </label>

        {error && <div className="inline-error">{error}</div>}

        <div className="detail-actions">
          <button className="btn primary" onClick={save} disabled={busy}>
            {busy ? 'Saving…' : 'Save to vault'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
