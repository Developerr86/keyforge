// Orchestrates the full Phase 1 pipeline:
//   prompt dest → clone → detect stacks → run installs → detect keys → launch
// All business logic lives in src/core/*; this file only wires + presents.

import path from 'node:path';
import { cloneRepo, isDestinationUsable, isLikelyGitUrl, repoNameFromUrl } from '../../core/clone.js';
import { detectStacks } from '../../core/detect.js';
import { runInstalls } from '../../core/install.js';
import { buildPythonInstallCommands, requiredToolFor } from '../../core/python.js';
import { checkTool } from '../../core/tools.js';
import { detectRequiredKeys } from '../../core/env.js';
import { launchProject } from '../../core/launch.js';
import { isKeyForgeError } from '../../shared/errors.js';
import type { OpenTarget } from '../../shared/types.js';
import { PROVIDER_HINTS } from '../../core/providers.js';
import { ui } from '../ui/output.js';
import {
  promptCondaEnvName,
  promptDestination,
  promptOpenTarget,
  promptPythonEnv,
  promptReselectEnv,
} from '../ui/prompts.js';

export interface CloneCommandOptions {
  dest?: string;
  open?: string;
  install?: boolean; // commander sets `false` for --no-install
}

function providerLabel(id: string | null): string {
  if (!id) return 'unknown provider';
  return PROVIDER_HINTS.find((p) => p.id === id)?.label ?? id;
}

export async function runCloneCommand(repoUrl: string, options: CloneCommandOptions): Promise<void> {
  ui.banner();

  if (!isLikelyGitUrl(repoUrl)) {
    ui.error(`"${repoUrl}" doesn't look like a git URL.`);
    ui.dim('Try something like: kf https://github.com/owner/repo');
    process.exitCode = 1;
    return;
  }

  const repoName = repoNameFromUrl(repoUrl);

  // --- Destination ---
  let dest = options.dest ? path.resolve(options.dest) : await promptDestination(repoName);
  while (!isDestinationUsable(dest)) {
    ui.warn(`"${dest}" already exists and isn't empty.`);
    dest = await promptDestination(repoName);
  }

  // --- Clone ---
  ui.blank();
  ui.step(`Cloning ${repoName}`);
  const spinner = ui.spinner(`Cloning into ${dest}`);
  try {
    await cloneRepo({
      repoUrl,
      destination: dest,
      onProgress: (pct) => {
        spinner.text = `Cloning into ${dest}  ${pct}%`;
      },
    });
    spinner.succeed(`Cloned into ${dest}`);
  } catch (err) {
    spinner.fail('Clone failed');
    reportError(err);
    process.exitCode = 1;
    return;
  }

  // --- Detect stacks ---
  ui.blank();
  ui.step('Detecting tech stack');
  const stacks = detectStacks(dest);

  if (stacks.length === 0) {
    ui.warn('No known dependency files detected.');
    ui.dim('You may need to set this project up manually.');
  } else {
    for (const stack of stacks) {
      if (stack.autoRun) {
        ui.success(`${stack.label}  ${ui.label.dim('(' + stack.marker + ')')}`);
      } else {
        ui.info(`${ui.label.yellow('•')} ${stack.label}  ${ui.label.dim('(' + stack.marker + ')')}`);
        if (stack.note) ui.dim('  ' + stack.note);
      }
    }
  }

  // --- Install ---
  const autoStacks = stacks.filter((s) => s.autoRun && s.installCommands.length > 0);
  if (options.install !== false && autoStacks.length > 0) {
    // For pip-based Python stacks, ask which environment to install into and
    // rebuild that stack's commands before running anything.
    for (const stack of autoStacks) {
      if (!stack.python) continue;
      ui.blank();
      let strategy = await promptPythonEnv(stack.label);

      // Verify the chosen strategy's tool exists; if not, notify precisely and
      // let the user re-select (or proceed anyway).
      for (;;) {
        const tool = requiredToolFor(strategy);
        const check = await checkTool(tool);
        if (check.status === 'available') break;

        ui.blank();
        if (check.status === 'not-on-path') {
          ui.warn(`${check.tool} is installed but not on your PATH${check.foundAt ? ` (found at ${check.foundAt})` : ''}.`);
        } else {
          ui.warn(`${check.tool} isn't installed.`);
        }
        if (check.hint) ui.dim(check.hint);
        ui.blank();

        const reselect = await promptReselectEnv(check.tool);
        if (!reselect) break; // proceed anyway with the current strategy
        strategy = await promptPythonEnv(stack.label);
      }

      const condaEnvName =
        strategy === 'conda' ? await promptCondaEnvName(repoName) : undefined;
      stack.installCommands = buildPythonInstallCommands(strategy, stack.python.target, {
        dir: dest,
        condaEnvName,
      });
    }

    ui.blank();
    ui.step('Installing dependencies');
    const outcomes = await runInstalls(autoStacks, dest, {
      onCommand: (stack, command) => {
        ui.blank();
        ui.info(ui.label.bold(`$ ${command}`) + ui.label.dim(`  · ${stack.label}`));
      },
      onAudit: (_stack, vulns) => {
        ui.blank();
        ui.warn(`npm found ${vulns} vulnerability(ies) — running npm audit fix`);
      },
    });
    ui.blank();
    for (const outcome of outcomes) {
      if (outcome.success) {
        ui.success(`${outcome.stack.label} installed`);
        if (outcome.audit?.fixAttempted) {
          ui.dim(`  ran npm audit fix on ${outcome.audit.vulnerabilities} vulnerability(ies)`);
        } else if (outcome.audit) {
          ui.dim('  npm audit: no vulnerabilities');
        }
      } else {
        ui.error(outcome.error ?? `${outcome.stack.label} failed`);
      }
    }
  } else if (options.install === false) {
    ui.dim('Skipped installs (--no-install).');
  }

  // --- Detect required API keys (detect-only in Phase 1) ---
  ui.blank();
  ui.step('Checking for required API keys');
  const keyResult = detectRequiredKeys(dest);
  if (keyResult.keys.length === 0) {
    ui.success('No API keys appear to be required.');
  } else {
    ui.warn(`This project needs ${keyResult.keys.length} credential(s). KeyForge will not set these yet:`);
    ui.blank();
    for (const key of keyResult.keys) {
      const where = key.source === 'env-example' ? key.file : `${key.file}, not in env example`;
      ui.info(
        `${ui.label.bold(key.name)}  ${ui.label.cyan(providerLabel(key.provider))}  ${ui.label.dim('— ' + where)}`,
      );
    }
    ui.blank();
    ui.dim('Phase 1 only detects these. Add them to your .env manually for now.');
  }

  // --- Launch ---
  ui.blank();
  let openTarget: OpenTarget;
  if (options.open === 'vscode' || options.open === 'terminal' || options.open === 'none') {
    openTarget = options.open;
  } else {
    openTarget = await promptOpenTarget();
  }
  const launch = await launchProject(dest, openTarget);
  if (launch.opened) ui.success(launch.message);
  else if (openTarget !== 'none') ui.warn(launch.message);

  // --- Summary ---
  ui.blank();
  ui.step('Done');
  ui.success(`${repoName} is ready at ${dest}`);
  if (keyResult.keys.length > 0) {
    ui.dim(`Remember to add ${keyResult.keys.length} API key(s) before running it.`);
  }
  ui.blank();
}

function reportError(err: unknown): void {
  if (isKeyForgeError(err)) {
    ui.error(err.message);
  } else {
    ui.error('Unexpected error.');
    ui.dim(err instanceof Error ? err.message : String(err));
  }
}
