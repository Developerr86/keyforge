// `kf run [path]` — run the full KeyForge setup pipeline on an existing local
// directory (one not freshly cloned via `kf clone`). Thin wrapper over the shared
// runSetup pipeline: validate the path, prompt for a Python strategy, confirm
// merge mode if a .env already exists, then delegate. Supports --dry-run / --json.

import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { detectStacks } from '../../core/detect.js';
import { runSetup } from '../../core/setup.js';
import type { PythonEnvStrategy } from '../../shared/types.js';
import { ui, renderDryRunPreview, emitJson } from '../ui/output.js';
import { makeEnvResolver, analyzeEnvForMerge } from '../envResolve.js';
import { buildInteractiveHooks } from '../setupHooks.js';
import { resolvePythonStrategy } from '../pythonPrompt.js';
import { fail, resolveOpenTarget, envelopeFromError, renderStacks } from '../commandUtil.js';
import { stacksJson, installResultsJson, envJson } from '../jsonView.js';
import { VERSION } from '../version.js';
import { promptConfirm } from '../ui/prompts.js';

export interface RunCommandOptions {
  install?: boolean; // commander sets false for --no-install
  env?: boolean; // commander sets false for --no-env
  open?: string;
  dryRun?: boolean;
  json?: boolean;
  vaultMatch?: boolean; // commander sets false for --no-vault-match
}

export async function runRunCommand(pathArg: string | undefined, options: RunCommandOptions): Promise<void> {
  const json = options.json === true;
  const dryRun = options.dryRun === true;
  try {
    await runFlow(pathArg, options, json, dryRun);
  } catch (err) {
    if (json) {
      const { code, message } = envelopeFromError(err, 'RUN_ERROR');
      fail(true, code, message, () => {});
      return;
    }
    throw err; // index.ts handles ExitPromptError and unexpected errors
  }
}

async function runFlow(
  pathArg: string | undefined,
  options: RunCommandOptions,
  json: boolean,
  dryRun: boolean,
): Promise<void> {
  if (!json) ui.banner();

  const dir = path.resolve(pathArg ?? process.cwd());

  // --- 1. Validate the path. ---
  if (!existsSync(dir)) {
    fail(json, 'RUN_ERROR', `No directory found at ${dir}`, () => ui.error(`No directory found at ${dir}`));
    return;
  }
  if (!statSync(dir).isDirectory()) {
    fail(json, 'RUN_ERROR', `${dir} is a file, not a project directory`, () =>
      ui.error(`${dir} is a file, not a project directory`),
    );
    return;
  }

  const noInstall = options.install === false;
  let noEnv = options.env === false;
  const noVaultMatch = options.vaultMatch === false;
  const explicitOpen = resolveOpenTarget(options.open);
  const stacks = detectStacks(dir);

  // --- 2/3. Dry-run: plan only. ---
  if (dryRun) {
    const result = await runSetup({
      projectDir: dir,
      dryRun: true,
      json,
      noInstall,
      noEnv,
      noVaultMatch,
      openIn: explicitOpen,
      stacks,
      resolveEnvVars: noVaultMatch ? undefined : makeEnvResolver({ dest: dir, json, dryRun: true }),
    });
    const preview = result.dryRunPreview!;
    if (json) emitJson({ ok: true, command: 'run', dryRun: true, preview });
    else renderDryRunPreview(preview, `kf run ${dir}`);
    return;
  }

  if (!json) {
    ui.blank();
    ui.step('Detecting tech stack');
    renderStacks(stacks);
  }

  // --- 4. Python strategy. ---
  let pythonStrategy: PythonEnvStrategy | undefined;
  let pythonEnvName: string | undefined;
  let pythonStrategyDefaulted = false;
  const pipStack = stacks.find((s) => s.python && s.autoRun);
  if (!noInstall && pipStack) {
    if (json) {
      pythonStrategy = 'venv';
      pythonStrategyDefaulted = true;
    } else {
      const chosen = await resolvePythonStrategy(pipStack.label, path.basename(dir));
      pythonStrategy = chosen.strategy;
      pythonEnvName = chosen.envName;
    }
  }
  if (noInstall && !json) ui.dim('Skipped installs (--no-install).');

  // --- 5. Merge-mode confirmation when a .env already exists (interactive). ---
  // Skipped under --no-vault-match: this command writes no .env in that mode.
  if (!noEnv && !json && !noVaultMatch) {
    const analysis = analyzeEnvForMerge(dir);
    const envExists = existsSync(path.join(dir, '.env'));
    if (analysis.exampleFile && envExists) {
      ui.blank();
      ui.warn(
        `.env already exists (${analysis.existingCount} vars). KeyForge will add/update ${analysis.missing.length} missing vars.`,
      );
      ui.dim('Existing values will not be overwritten.');
      const cont = await promptConfirm('Continue?', true);
      if (!cont) {
        noEnv = true;
        ui.dim('Skipping env injection.');
      }
    }
  }

  // --- 6/7. Run the shared pipeline. ---
  const result = await runSetup(
    {
      projectDir: dir,
      dryRun: false,
      json,
      noInstall,
      noEnv,
      noVaultMatch,
      openIn: json ? (explicitOpen ?? 'none') : explicitOpen,
      stacks,
      pythonStrategy,
      pythonEnvName,
      resolveEnvVars: noVaultMatch ? undefined : makeEnvResolver({ dest: dir, json, dryRun: false }),
    },
    buildInteractiveHooks({ json }),
  );

  // --- 8. Summary. ---
  if (json) {
    emitJson({
      ok: true,
      command: 'run',
      version: VERSION,
      projectDir: dir,
      stacks: stacksJson(result.stacks, pythonStrategy ?? 'venv'),
      installResults: installResultsJson(result.installResults, pythonStrategy ?? 'venv'),
      env: envJson(result.envResult, { includeMergeMode: true }),
      unresolvedEnvVars: result.unresolvedEnvVars,
      warnings: result.warnings,
      pythonStrategyDefaulted,
      dryRun: false,
    });
    return;
  }

  ui.blank();
  ui.step('Done');
  ui.success(`${path.basename(dir)} is ready at ${dir}`);
  ui.blank();
}
