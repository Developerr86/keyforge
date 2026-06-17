// A masked vault value with a reveal toggle. The decrypted value is fetched
// on-demand via the daemon (vault.show) and dropped from memory on hide —
// it is never kept in any global store (Security 4).

import { useState } from 'react';
import { vaultShow } from '../api/vault';
import type { DaemonError } from '../api/vault';

export function MaskedValue({ entryId }: { entryId: string }) {
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function reveal() {
    setBusy(true);
    setErr(null);
    try {
      const r = await vaultShow(entryId);
      setShown(r.value);
    } catch (e) {
      setErr((e as DaemonError)?.message ?? 'Failed to reveal');
    } finally {
      setBusy(false);
    }
  }

  if (shown === null) {
    return (
      <span className="masked">
        <span className="dots">••••••••••</span>
        <button className="link sm" onClick={reveal} disabled={busy}>
          {busy ? '…' : 'Show'}
        </button>
        {err && <span className="inline-error sm">{err}</span>}
      </span>
    );
  }
  return (
    <span className="revealed">
      <code className="value">{shown}</code>
      <button className="link sm" onClick={() => setShown(null)}>
        Hide
      </button>
    </span>
  );
}
