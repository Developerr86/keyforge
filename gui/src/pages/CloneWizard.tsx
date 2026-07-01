import { useEffect, useRef, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { openPath, openUrl } from '@tauri-apps/plugin-opener';
import { listen } from '@tauri-apps/api/event';
import { cloneRepoStream, writeEnv } from '../api/cli';
import { vaultAdd, vaultClassify, vaultMatchEnvVars, type DaemonError } from '../api/vault';
import { recordClone } from '../api/history';
import { useSettings } from '../state/settings';
import { fetchRepoMetadata, fetchEnvExample, parseGithubUrl, type GhRepoMetadata } from '../api/gh';
import type { DaemonMatchView, GuiOpenTarget, WriteEnvResult } from '../types';
import { CustomSelect } from '../components/CustomSelect';
import { Clipboard, Check, Terminal, Play, HelpCircle, Key, ArrowRight } from 'lucide-react';

type Step = 'url' | 'preview' | 'cloning' | 'resolve' | 'writing' | 'done' | 'error';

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

interface LogEntry {
  stream: string;
  text: string;
}

function isRepoUrl(s: string): boolean {
  const t = s.trim();
  const lower = t.toLowerCase();
  return (t.startsWith('https://') || t.startsWith('http://') || t.startsWith('git@')) &&
         (lower.includes('github.com/') || lower.includes('gitlab.com/') || lower.includes('bitbucket.org/'));
}

function parseEnvExample(content: string): string[] {
  const lines = content.split(/\r?\n/);
  const vars = new Set<string>();
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('#') || trimmed === '') continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (match) {
      vars.add(match[1]);
    }
  }
  return Array.from(vars);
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

  // Clipboard detection
  const [clipboardUrl, setClipboardUrl] = useState<string | null>(null);

  // Metadata / Env Preview States
  const [ghLoading, setGhLoading] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);
  const [ghMetadata, setGhMetadata] = useState<GhRepoMetadata | null>(null);
  const [envPreview, setEnvPreview] = useState<{ name: string; matched: boolean }[]>([]);

  // Verbose logs & progress states
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [activeTask, setActiveTask] = useState<'clone' | 'install' | 'env' | 'done'>('clone');
  const [clonePct, setClonePct] = useState(0);

  const consoleEndRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (prefillUrl) {
      setRepoUrl(prefillUrl);
    }
  }, [prefillUrl]);

  // Check clipboard on mount
  useEffect(() => {
    navigator.clipboard.readText()
      .then((text) => {
        if (isRepoUrl(text)) setClipboardUrl(text.trim());
      })
      .catch(() => {});

    const un = listen<string>('clipboard-repo-url', (e) => {
      setClipboardUrl(e.payload);
    });
    return () => {
      void un.then((f) => f());
    };
  }, []);

  // When step changes to preview, load metadata
  useEffect(() => {
    if (step === 'preview' && repoUrl) {
      // Set default destination if not set yet
      if (!dest) {
        setDest(joinPath('', repoNameFromUrl(repoUrl)));
        // Get parent directory defaults via Tauri Dialog if possible, or fall back to repository name
        setDest(repoNameFromUrl(repoUrl));
      }
      loadGhMetadata();
    }
  }, [step, repoUrl]);

  // Autoscroll the console logs
  useEffect(() => {
    if (consoleEndRef.current) {
      consoleEndRef.current.scrollTop = consoleEndRef.current.scrollHeight;
    }
  }, [logs]);

  async function loadGhMetadata() {
    setGhLoading(true);
    setGhError(null);
    setGhMetadata(null);
    setEnvPreview([]);

    const ghInfo = parseGithubUrl(repoUrl);
    if (!ghInfo) {
      setGhError('Metadata preview is only supported for GitHub repositories.');
      setGhLoading(false);
      return;
    }

    try {
      // Fetch repo view details
      const meta = await fetchRepoMetadata(repoUrl);
      setGhMetadata(meta);

      // Fetch required env vars
      const envEx = await fetchEnvExample(ghInfo.owner, ghInfo.repo).catch(() => null);
      if (envEx) {
        const names = parseEnvExample(envEx);
        if (names.length > 0) {
          const m = await vaultMatchEnvVars(names).catch(() => []);
          const previewList = names.map(name => {
            const match = m.find(x => x.envVarName === name);
            return {
              name,
              matched: !!(match && match.matched),
            };
          });
          setEnvPreview(previewList);
        }
      }
    } catch (e: any) {
      if (e === 'GH_CLI_NOT_INSTALLED') {
        setGhError('GH_CLI_NOT_INSTALLED');
      } else {
        setGhError(e.message || String(e));
      }
    } finally {
      setGhLoading(false);
    }
  }

  async function pickDest() {
    const parent = await openDialog({ directory: true, multiple: false, title: 'Where should KeyForge clone?' });
    if (typeof parent === 'string') {
      setDest(joinPath(parent, repoNameFromUrl(repoUrl)));
    }
  }

  async function execute() {
    setStep('cloning');
    setError(null);
    setLogs([]);
    setActiveTask('clone');
    setClonePct(0);

    // Set up Tauri event listener for CLI logs
    const unlisten = listen<LogEntry>('cli-log', (event) => {
      const line = event.payload;
      setLogs((prev) => [...prev, line]);

      if (line.text.startsWith('[PROGRESS] ')) {
        const msg = line.text.replace('[PROGRESS] ', '').trim();
        if (msg.startsWith('Cloning the repository:')) {
          setActiveTask('clone');
          const pctMatch = msg.match(/(\d+)%/);
          if (pctMatch) {
            setClonePct(parseInt(pctMatch[1], 10));
          }
        } else if (msg === 'Cloning the repository...') {
          setActiveTask('clone');
        } else if (msg.startsWith('Setting up packages')) {
          setActiveTask('install');
        } else if (msg === 'Plugging in keys...') {
          setActiveTask('env');
        }
      }
    });

    try {
      const res = await cloneRepoStream({ repoUrl, dest, install });
      (await unlisten)();
      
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
      (await unlisten)();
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

  // overall progress percentage based on active task
  const progressPct =
    activeTask === 'clone'
      ? Math.floor(clonePct * 0.4)
      : activeTask === 'install'
      ? 40 + 40
      : activeTask === 'env'
      ? 90
      : 100;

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
          {clipboardUrl && clipboardUrl !== repoUrl && (
            <div className="clipboard-btn-container">
              <button className="clipboard-btn" onClick={() => setRepoUrl(clipboardUrl)}>
                <Clipboard size={14} /> Use URL from clipboard: <span className="mono small" style={{ fontWeight: 'normal' }}>{clipboardUrl}</span>
              </button>
            </div>
          )}
          <div className="detail-actions" style={{ marginTop: '16px' }}>
            <button className="btn primary" disabled={repoUrl.trim() === ''} onClick={() => setStep('preview')}>
              Next
            </button>
          </div>
        </div>
      )}

      {step === 'preview' && (
        <div className="card" style={{ maxWidth: '850px' }}>
          <div className="preview-grid">
            <div className="repo-meta-section">
              <h2>Repo Details</h2>
              {ghLoading ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="step-spinner" /> Loading repository details...
                </div>
              ) : ghError === 'GH_CLI_NOT_INSTALLED' ? (
                <div className="inline-error" style={{ fontSize: '12px', margin: 0 }}>
                  <strong>GitHub CLI (gh) not found.</strong>
                  <div style={{ marginTop: '4px', fontWeight: 'normal' }}>
                    Install `gh` and run `gh auth login` to preview stars, description, and required keys.
                  </div>
                </div>
              ) : ghError ? (
                <p className="muted small">{ghError}</p>
              ) : ghMetadata ? (
                <>
                  <div className="meta-row">
                    <span className="muted">Name</span>
                    <strong>{ghMetadata.owner.login}/{ghMetadata.name}</strong>
                  </div>
                  <div className="meta-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '4px' }}>
                    <span className="muted">Description</span>
                    <span style={{ fontSize: '13px', fontWeight: 'normal', textAlign: 'left' }}>
                      {ghMetadata.description || '(No description)'}
                    </span>
                  </div>
                  <div className="meta-row">
                    <span className="muted">Stars</span>
                    <span>★ {ghMetadata.stargazerCount.toLocaleString()}</span>
                  </div>
                  {ghMetadata.primaryLanguage && (
                    <div className="meta-row">
                      <span className="muted">Language</span>
                      <span>{ghMetadata.primaryLanguage.name}</span>
                    </div>
                  )}
                </>
              ) : (
                <p className="muted small">Could not load repository information.</p>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <h2>Configuration</h2>
              <label className="fld">
                Destination
                <div className="row-inline">
                  <input className="field grow" value={dest} onChange={(e) => setDest(e.target.value)} placeholder="Choose a folder…" />
                  <button className="btn" onClick={pickDest}>
                    Browse…
                  </button>
                </div>
              </label>

              <label className="row" style={{ padding: '4px 0' }}>
                <span>Install dependencies</span>
                <input type="checkbox" checked={install} onChange={(e) => setInstall(e.target.checked)} />
              </label>

              <label className="row" style={{ padding: '4px 0' }}>
                <span>Open when done</span>
                <CustomSelect 
                  value={openTarget} 
                  onChange={(val) => setOpenTarget(val as GuiOpenTarget)}
                  options={[
                    { label: 'VS Code', value: 'vscode' },
                    { label: 'File manager', value: 'folder' },
                    { label: 'Nothing', value: 'none' }
                  ]}
                />
              </label>

              {envPreview.length > 0 && (
                <div style={{ marginTop: '10px' }}>
                  <h3 className="muted" style={{ fontSize: '11px', textTransform: 'uppercase', marginBottom: '8px' }}>
                    Required Environment Variables ({envPreview.length})
                  </h3>
                  <div className="env-required-list">
                    {envPreview.map((item) => (
                      <div className="env-req-item" key={item.name}>
                        <span className="mono small">{item.name}</span>
                        {item.matched ? (
                          <span className="badge good" style={{ fontSize: '10px' }}>✓ Matched in Vault</span>
                        ) : (
                          <span className="badge bad" style={{ fontSize: '10px', color: 'var(--warn)', borderColor: 'var(--warn)' }}>✗ Missing</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="detail-actions" style={{ marginTop: '24px', borderTop: '1px solid rgba(20,30,0,0.16)', paddingTop: '16px' }}>
            <button className="btn" onClick={() => setStep('url')}>
              Back
            </button>
            <button className="btn primary" onClick={execute}>
              Clone & set up
            </button>
          </div>
        </div>
      )}

      {step === 'cloning' && (
        <div className="card center" style={{ maxWidth: '600px' }}>
          <h2>Setting up project...</h2>
          <p className="muted" style={{ fontSize: '13px' }}>
            KeyForge is preparing your repository and resolving matching keys.
          </p>

          <div className="progress-bar-container">
            <div className="progress-bar-fill" style={{ width: `${progressPct}%` }} />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '8px' }}>
            <button className="link sm" style={{ display: 'flex', alignItems: 'center', gap: '6px' }} onClick={() => setShowLogs(!showLogs)}>
              <Terminal size={14} /> {showLogs ? 'Show Steps' : 'Show Logs'}
            </button>
          </div>

          {showLogs ? (
            <pre ref={consoleEndRef} className="logs-console">
              {logs.length === 0
                ? 'Initializing setup...\n'
                : logs.map((l, i) => `[${l.stream.toUpperCase()}] ${l.text}\n`)}
            </pre>
          ) : (
            <>
              <div className="agent-steps">
                <div className={`agent-step ${activeTask === 'clone' ? 'active' : ''}`}>
                  <span className="agent-step-icon" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {activeTask === 'clone' ? (
                      <span className="step-spinner" />
                    ) : progressPct > 40 ? (
                      <Check size={16} className="good" />
                    ) : (
                      <Play size={14} className="muted" />
                    )}
                  </span>
                  <span>Cloning the repository... {clonePct > 0 && activeTask === 'clone' ? `(${clonePct}%)` : ''}</span>
                </div>

                <div className={`agent-step ${activeTask === 'install' ? 'active' : ''}`}>
                  <span className="agent-step-icon" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {activeTask === 'install' ? (
                      <span className="step-spinner" />
                    ) : progressPct > 80 ? (
                      <Check size={16} className="good" />
                    ) : (
                      <Play size={14} className="muted" />
                    )}
                  </span>
                  <span>Setting up packages (installing dependencies)</span>
                </div>

                <div className={`agent-step ${activeTask === 'env' ? 'active' : ''}`}>
                  <span className="agent-step-icon" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {activeTask === 'env' ? (
                      <span className="step-spinner" />
                    ) : activeTask === 'done' ? (
                      <Check size={16} className="good" />
                    ) : (
                      <Play size={14} className="muted" />
                    )}
                  </span>
                  <span>Plugging in keys from Vault</span>
                </div>
              </div>

              {activeTask === 'env' && (
                <div className="key-flow-wrapper">
                  <div className="key-flow-box">
                    <Key size={14} style={{ color: 'var(--accent)' }} /> Vault
                  </div>
                  <div className="key-flow-track">
                    <span className="flying-key-item">🔑</span>
                    <span className="flying-key-item f2">🔑</span>
                    <span className="flying-key-item f3">🔑</span>
                  </div>
                  <div className="key-flow-box">
                    📁 .env file
                  </div>
                </div>
              )}
            </>
          )}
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
  const order: Step[] = ['url', 'preview', 'resolve', 'done'];
  const labels: Record<string, string> = {
    url: 'URL',
    preview: 'Preview',
    resolve: 'Environment',
    done: 'Done',
  };
  const activeIdx = order.indexOf(
    step === 'cloning' ? 'preview' : step === 'writing' ? 'resolve' : step === 'error' ? 'url' : step,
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
