// Clone Wizard (Phase 4 §8.3 / §6). Step flow:
//   URL → destination → options → clone (kf clone --no-vault-match) →
//   resolve env (daemon match + form for unmatched) → write-env → summary.
//
// This is the orchestration §6 describes: the daemon resolves vault matches and
// `kf write-env` writes `.env`, so the daemon stays narrow (vault only) and the
// clone pipeline (setup.ts) is unchanged.

import { useEffect, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { openPath, openUrl } from '@tauri-apps/plugin-opener';
import { cloneRepo, writeEnv } from '../api/cli';
import { vaultAdd, vaultClassify, vaultMatchEnvVars, type DaemonError } from '../api/vault';
import { recordClone } from '../api/history';
import { useSettings } from '../state/settings';
import type { DaemonMatchView, GuiOpenTarget, WriteEnvResult } from '../types';

type Step = 'url' | 'dest' | 'options' | 'cloning' | 'resolve' | 'writing' | 'done' | 'error';

function repoNameFromUrl(url: string): string {
  const cleaned = url.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const seg = cleaned.split(/[/:]/).pop();
  return seg && seg.length > 0 ? seg : 'project';
}

function joinPath(parent: string, name: string): string {
  const sep = parent.endsWith('/') || parent.endsWith('\\') ? '' : '/';
  return `${parent}${sep}${name}`;
}

interface Unmatched {
  name: string;
  value: string;
  save: boolean;
}

export function CloneWizard({
  prefillUrl,
  onDone,
}: {
  prefillUrl?: string;
  onDone: () => void;
}) {
  const { settings } = useSettings();
  const [step, setStep] = useState<Step>('url');
  const [repoUrl, setRepoUrl] = useState(prefillUrl ?? '');
  const [dest, setDest] = useState('');
  const [install, setInstall] = useState(true);
  const [openTarget, setOpenTarget] = useState<GuiOpenTarget>(settings.defaultOpen);

  const [projectDir, setProjectDir] = useState('');
  const [matches, setMatches] = useState<DaemonMatchView[]>([]);
  const [unmatched, setUnmatched] = useState<Unmatched[]>([]);
  const [writeResult, setWriteResult] = useState<WriteEnvResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (prefillUrl) setRepoUrl(prefillUrl);
  }, [prefillUrl]);

  async function pickDest() {
    const parent = await openDialog({ directory: true, multiple: false, title: 'Where should KeyForge clone?' });
    if (typeof parent === 'string') {
      setDest(joinPath(parent, repoNameFromUrl(repoUrl)));
    }
  }

  async function execute() {
    setStep('cloning');
    setError(null);
    try {
      const res = await cloneRepo({ repoUrl, dest, install });
      if (!res.ok) {
        fail(res.error?.message ?? 'Clone failed');
        return;
      }
      const dir = res.projectDir ?? dest;
      setProjectDir(dir);
      const names = res.unresolvedEnvVars ?? [];
      if (names.length === 0) {
        await finish(dir, []);
        return;
      }
      const m = await vaultMatchEnvVars(names);
      setMatches(m);
      setUnmatched(m.filter((x) => !x.matched).map((x) => ({ name: x.envVarName, value: '', save: false })));
      setStep('resolve');
    } catch (e) {
      fail((e as DaemonError)?.message ?? String(e));
    }
  }

  async function submitEnv() {
    setStep('writing');
    try {
      const vars: { name: string; value: string }[] = [];
      for (const m of matches) {
        if (m.matched && m.value != null) vars.push({ name: m.envVarName, value: m.value });
      }
      for (const u of unmatched) {
        if (u.value.trim() !== '') vars.push({ name: u.name, value: u.value });
      }
      await finish(projectDir, vars);

      // Save-to-vault for the entries the user opted to keep.
      for (const u of unmatched) {
        if (u.save && u.value.trim() !== '') {
          const cls = await vaultClassify(u.name, u.value).catch(() => null);
          await vaultAdd({
            category: cls?.category ?? 'api-keys',
            type: cls?.type ?? 'custom',
            name: null,
            envVarName: u.name,
            value: u.value,
            provider: cls?.provider ?? null,
            isDefault: false,
            isMachineLocal: cls?.isMachineLocal ?? false,
            lastValidated: null,
            isValid: null,
            tags: [],
          }).catch(() => {});
        }
      }
    } catch (e) {
      fail((e as DaemonError)?.message ?? String(e));
    }
  }

  async function finish(dir: string, vars: { name: string; value: string }[]) {
    let result: WriteEnvResult | null = null;
    if (vars.length > 0) {
      result = await writeEnv(dir, vars);
      setWriteResult(result);
    }
    await recordClone(repoUrl, dir, 'success').catch(() => {});
    await openProject(dir);
    setStep('done');
  }

  async function openProject(dir: string) {
    try {
      if (openTarget === 'vscode') await openUrl(`vscode://file/${dir}`);
      else if (openTarget === 'folder') await openPath(dir);
    } catch {
      /* opening is best-effort */
    }
  }

  function fail(message: string) {
    setError(message);
    setStep('error');
    void recordClone(repoUrl, dest, 'failure').catch(() => {});
  }

  // --- Render per step ---
  return (
    <div className="page">
      <h1>Clone a repo</h1>
      <Stepper step={step} />

      {step === 'url' && (
        <div className="card">
          <label className="fld">
            Repository URL
            <input
              className="field"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/owner/repo"
              autoFocus
            />
          </label>
          <div className="detail-actions">
            <button className="btn primary" disabled={repoUrl.trim() === ''} onClick={() => setStep('dest')}>
              Next
            </button>
          </div>
        </div>
      )}

      {step === 'dest' && (
        <div className="card">
          <label className="fld">
            Destination
            <div className="row-inline">
              <input className="field grow" value={dest} onChange={(e) => setDest(e.target.value)} placeholder="Choose a folder…" />
              <button className="btn" onClick={pickDest}>
                Browse…
              </button>
            </div>
          </label>
          <div className="detail-actions">
            <button className="btn" onClick={() => setStep('url')}>
              Back
            </button>
            <button className="btn primary" disabled={dest.trim() === ''} onClick={() => setStep('options')}>
              Next
            </button>
          </div>
        </div>
      )}

      {step === 'options' && (
        <div className="card">
          <label className="row">
            <span>Install dependencies</span>
            <input type="checkbox" checked={install} onChange={(e) => setInstall(e.target.checked)} />
          </label>
          <label className="row">
            <span>Open when done</span>
            <select value={openTarget} onChange={(e) => setOpenTarget(e.target.value as GuiOpenTarget)}>
              <option value="vscode">VS Code</option>
              <option value="folder">File manager</option>
              <option value="none">Nothing</option>
            </select>
          </label>
          <div className="detail-actions">
            <button className="btn" onClick={() => setStep('dest')}>
              Back
            </button>
            <button className="btn primary" onClick={execute}>
              Clone & set up
            </button>
          </div>
        </div>
      )}

      {step === 'cloning' && (
        <div className="card center">
          <div className="spinner" />
          <p className="muted">Cloning and setting up… this can take a minute.</p>
        </div>
      )}

      {step === 'resolve' && (
        <div className="card">
          <h2>Fill in the environment</h2>
          <p className="muted">
            {matches.filter((m) => m.matched).length} value(s) matched your vault and will be injected.
          </p>
          {matches.filter((m) => m.matched).length > 0 && (
            <ul className="match-list">
              {matches
                .filter((m) => m.matched)
                .map((m) => (
                  <li key={m.envVarName}>
                    <span className="mono small">{m.envVarName}</span>
                    <span className="badge good">
                      vault{m.entry?.type ? ` · ${m.entry.type}` : ''}
                    </span>
                  </li>
                ))}
            </ul>
          )}

          {unmatched.length > 0 ? (
            <>
              <p className="muted">{unmatched.length} value(s) need your input:</p>
              {unmatched.map((u, i) => (
                <div className="unmatched-row" key={u.name}>
                  <label className="fld grow">
                    <span className="mono small">{u.name}</span>
                    <input
                      className="field"
                      type="password"
                      value={u.value}
                      onChange={(e) => {
                        const copy = [...unmatched];
                        copy[i] = { ...u, value: e.target.value };
                        setUnmatched(copy);
                      }}
                    />
                  </label>
                  <label className="save-check">
                    <input
                      type="checkbox"
                      checked={u.save}
                      onChange={(e) => {
                        const copy = [...unmatched];
                        copy[i] = { ...u, save: e.target.checked };
                        setUnmatched(copy);
                      }}
                    />
                    save to vault
                  </label>
                </div>
              ))}
            </>
          ) : (
            <p className="muted">No unmatched values — nothing to enter.</p>
          )}

          <div className="detail-actions">
            <button className="btn primary" onClick={submitEnv}>
              Write .env & finish
            </button>
          </div>
        </div>
      )}

      {step === 'writing' && (
        <div className="card center">
          <div className="spinner" />
          <p className="muted">Writing .env…</p>
        </div>
      )}

      {step === 'done' && (
        <div className="card">
          <h2>✓ {repoNameFromUrl(repoUrl)} is ready</h2>
          <p className="muted">{projectDir}</p>
          {writeResult?.written && writeResult.written.length > 0 && (
            <p>Wrote {writeResult.written.length} env var(s) to .env.</p>
          )}
          <div className="detail-actions">
            <button className="btn primary" onClick={onDone}>
              Done
            </button>
          </div>
        </div>
      )}

      {step === 'error' && (
        <div className="card">
          <h2 className="bad">Clone failed</h2>
          <pre className="error-box">{error}</pre>
          <div className="detail-actions">
            <button className="btn" onClick={() => setStep('url')}>
              Start over
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Stepper({ step }: { step: Step }) {
  const order: Step[] = ['url', 'dest', 'options', 'resolve', 'done'];
  const labels: Record<string, string> = {
    url: 'URL',
    dest: 'Destination',
    options: 'Options',
    resolve: 'Environment',
    done: 'Done',
  };
  const activeIdx = order.indexOf(
    step === 'cloning' ? 'options' : step === 'writing' ? 'resolve' : step === 'error' ? 'url' : step,
  );
  return (
    <div className="stepper">
      {order.map((s, i) => (
        <div key={s} className={`stepper-item${i <= activeIdx ? ' active' : ''}`}>
          <span className="stepper-dot">{i + 1}</span>
          {labels[s]}
        </div>
      ))}
    </div>
  );
}
