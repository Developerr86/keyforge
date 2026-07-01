// `kf clone <repo-url>` (and the bare `kf <url>` form).
//
// Clone-specific concerns only: URL/destination handling, the git clone itself,
// the Python-strategy prompt, and rendering. The shared detect → install → env →
// launch pipeline lives in core/setup.ts (runSetup), so kf clone and kf run never
// duplicate it (Phase 3 Rule 2). Supports --dry-run and --json.

import path from 'node:path';
import { cloneRepo, isDestinationUsable, isLikelyGitUrl, repoNameFromUrl } from '../../core/clone.js';
import { detectStacks } from '../../core/detect.js';
import { detectRequiredKeys } from '../../core/env.js';
import { runSetup } from '../../core/setup.js';
import { isKeyForgeError } from '../../shared/errors.js';
import type {
  DetectedStack,
  KeyDetectionResult,
  OpenTarget,
  PythonEnvStrategy,
} from '../../shared/types.js';
import { PROVIDER_HINTS } from '../../core/providers.js';
import { ui, renderDryRunPreview, emitJson } from '../ui/output.js';
import { makeEnvResolver } from '../envResolve.js';
import { buildInteractiveHooks } from '../setupHooks.js';
import { resolvePythonStrategy } from '../pythonPrompt.js';
import { fail, resolveOpenTarget, envelopeFromError, renderStacks } from '../commandUtil.js';
import { stacksJson, installResultsJson, envJson } from '../jsonView.js';
import { VERSION } from '../version.js';
import { promptDestination } from '../ui/prompts.js';

export interface CloneCommandOptions {
  dest?: string;
  open?: string;
  install?: boolean; // commander sets `false` for --no-install
  dryRun?: boolean;
  json?: boolean;
  vaultMatch?: boolean; // commander sets `false` for --no-vault-match
}

function providerLabel(id: string | null): string {
  if (!id) return 'unknown provider';
  return PROVIDER_HINTS.find((p) => p.id === id)?.label ?? id;
}

export async function runCloneCommand(repoUrl: string, options: CloneCommandOptions): Promise<void> {
  const json = options.json === true;
  const dryRun = options.dryRun === true;
  try {
    await cloneFlow(repoUrl, options, json, dryRun);
  } catch (err) {
    if (json) {
      const { code, message } = envelopeFromError(err, 'CLONE_ERROR');
      fail(true, code, message, () => {});
      return;
    }
    throw err; // index.ts handles ExitPromptError and unexpected errors
  }
}

async function cloneFlow(
  repoUrl: string,
  options: CloneCommandOptions,
  json: boolean,
  dryRun: boolean,
): Promise<void> {
  if (!json) ui.banner();

  if (!isLikelyGitUrl(repoUrl)) {
    fail(json, 'CLONE_ERROR', `"${repoUrl}" doesn't look like a git URL.`, () => {
      ui.error(`"${repoUrl}" doesn't look like a git URL.`);
      ui.dim('Try something like: kf https://github.com/owner/repo');
    });
    return;
  }

  const repoName = repoNameFromUrl(repoUrl);
  const noInstall = options.install === false;
  const noVaultMatch = options.vaultMatch === false;
  const explicitOpen = resolveOpenTarget(options.open);

  // --- Destination ---
  let dest: string;
  if (options.dest) {
    dest = path.resolve(options.dest);
  } else if (json || dryRun) {
    // No prompts in json/dry-run — fall back to the documented default.
    dest = path.resolve(process.cwd(), repoName);
  } else {
    dest = await promptDestination(repoName);
    while (!isDestinationUsable(dest)) {
      ui.warn(`"${dest}" already exists and isn't empty.`);
      dest = await promptDestination(repoName);
    }
  }
  if (!dryRun && (json || options.dest) && !isDestinationUsable(dest)) {
    fail(json, 'CLONE_ERROR', `"${dest}" already exists and isn't empty.`, () => {
      ui.error(`"${dest}" already exists and isn't empty.`);
    });
    return;
  }

  // --- Dry-run: plan only (no clone, so stacks/env can't be detected yet). ---
  if (dryRun) {
    const result = await runSetup({
      projectDir: dest,
      dryRun: true,
      json,
      noInstall,
      noEnv: false,
      noVaultMatch,
      openIn: explicitOpen,
      resolveEnvVars: noVaultMatch ? undefined : makeEnvResolver({ dest, json, dryRun: true }),
    });
    const preview = result.dryRunPreview!;
    preview.cloneStep = {
      description: 'Clone repo',
      wouldExecute: `git clone ${repoUrl} ${dest}`,
    };
    if (json) {
      emitJson({ ok: true, command: 'clone', dryRun: true, preview });
    } else {
      renderDryRunPreview(preview, `kf clone ${repoUrl}`);
      ui.dim('Stacks and env vars are detected after cloning — this previews the clone plan.');
    }
    return;
  }

  // --- Clone ---
  if (!json) {
    ui.blank();
    ui.step(`Cloning ${repoName}`);
  } else {
    console.error('[PROGRESS] Cloning the repository...');
  }
  const spinner = json ? null : ui.spinner(`Cloning into ${dest}`);
  try {
    await cloneRepo({
      repoUrl,
      destination: dest,
      onProgress: (pct) => {
        if (spinner) spinner.text = `Cloning into ${dest}  ${pct}%`;
        if (json) {
          console.error(`[PROGRESS] Cloning the repository: ${pct}%`);
        }
      },
    });
    spinner?.succeed(`Cloned into ${dest}`);
    if (json) {
      console.error('[PROGRESS] Cloning the repository: 100%');
    }
  } catch (err) {
    spinner?.fail('Clone failed');
    const { code, message } = envelopeFromError(err, 'CLONE_ERROR');
    fail(json, code, message, () => reportError(err));
    return;
  }

  // --- Detect (here, so we can prompt for a Python strategy). ---
  const stacks = detectStacks(dest);
  if (!json) {
    ui.blank();
    ui.step('Detecting tech stack');
    renderStacks(stacks);
  }

  // --- Python strategy (interactive only). ---
  let pythonStrategy: PythonEnvStrategy | undefined;
  let pythonEnvName: string | undefined;
  const pipStack = stacks.find((s) => s.python && s.autoRun);
  if (!noInstall && pipStack) {
    if (json) {
      pythonStrategy = 'venv';
    } else {
      const chosen = await resolvePythonStrategy(pipStack.label, repoName);
      pythonStrategy = chosen.strategy;
      pythonEnvName = chosen.envName;
    }
  }
  if (noInstall && !json) ui.dim('Skipped installs (--no-install).');

  // Required-keys report (clone-only Phase 1 flavour) — computed now, shown
  // after install via the onAfterInstall hook; reused in the summary.
  const keyResult = detectRequiredKeys(dest);

  const result = await runSetup(
    {
      projectDir: dest,
      dryRun: false,
      json,
      noInstall,
      noEnv: false,
      noVaultMatch,
      openIn: json ? (explicitOpen ?? 'none') : explicitOpen,
      stacks,
      pythonStrategy,
      pythonEnvName,
      resolveEnvVars: noVaultMatch ? undefined : makeEnvResolver({ dest, json, dryRun: false }),
    },
    buildInteractiveHooks({ json, onAfterInstall: () => renderKeysReport(keyResult) }),
  );

  // --- Summary ---
  if (json) {
    emitJson({
      ok: true,
      command: 'clone',
      version: VERSION,
      repoUrl,
      projectDir: dest,
      stacks: stacksJson(result.stacks, pythonStrategy ?? 'venv'),
      installResults: installResultsJson(result.installResults, pythonStrategy ?? 'venv'),
      env: envJson(result.envResult, { includeMergeMode: false }),
      unresolvedEnvVars: result.unresolvedEnvVars,
      warnings: result.warnings,
      dryRun: false,
    });
    return;
  }

  ui.blank();
  ui.step('Done');
  ui.success(`${repoName} is ready at ${dest}`);
  if (keyResult.keys.length > 0) {
    ui.dim(`Remember to add ${keyResult.keys.length} API key(s) before running it.`);
  }
  ui.blank();
}

// --- Clone-only rendering ----------------------------------------------------

function renderKeysReport(keyResult: KeyDetectionResult): void {
  ui.blank();
  ui.step('Checking for required API keys');
  if (keyResult.keys.length === 0) {
    ui.success('No API keys appear to be required.');
    return;
  }
  ui.warn(`This project needs ${keyResult.keys.length} credential(s). KeyForge will not set these yet:`);
  ui.blank();
  for (const key of keyResult.keys) {
    const where = key.source === 'env-example' ? key.file : `${key.file}, not in env example`;
    ui.info(
      `${ui.label.bold(key.name)}  ${ui.label.cyan(providerLabel(key.provider))}  ${ui.label.dim('— ' + where)}`,
    );
  }
  ui.blank();
  ui.dim('KeyForge will try to fill these from your vault next.');
}

function reportError(err: unknown): void {
  if (isKeyForgeError(err)) {
    ui.error(err.message);
  } else {
    ui.error('Unexpected error.');
    ui.dim(err instanceof Error ? err.message : String(err));
  }
}
