// The shared post-clone setup pipeline (Phase 3 §5).
//
// `runSetup` is the single place the detect → install → env → launch pipeline
// lives, so `kf clone` and `kf run` call the same code (Rule 2). It is a Core
// Engine module: ZERO imports from src/cli (Rule 1). The interactive, vault-bound
// steps (Python strategy prompt, vault match + env prompts) are injected by the
// CLI — the Python strategy as a plain option, the env resolution as a callback —
// and live UI is surfaced through the optional hooks below. When `dryRun` is set,
// every write/subprocess is replaced by preview population; no separate code path.

import { detectStacks } from './detect.js';
import { runInstalls } from './install.js';
import { buildPythonInstallCommands } from './python.js';
import { readEnvExampleNames } from './envFiles.js';
import { writeEnv } from './envWriter.js';
import { launchProject, type LaunchResult } from './launch.js';
import type {
  DetectedStack,
  DryRunEnvVar,
  DryRunPreview,
  EnvSetupResult,
  InstallOutcome,
  PythonEnvStrategy,
  SetupOptions,
  SetupResult,
  WriteEnvResult,
} from '../shared/types.js';

/** Live-output hooks the CLI supplies to render progress. All optional. */
export interface SetupHooks {
  onInstallStart?: (autoStacks: DetectedStack[]) => void;
  onInstallCommand?: (stack: DetectedStack, command: string) => void;
  onInstallAudit?: (stack: DetectedStack, vulnerabilities: number) => void;
  onInstallOutcomes?: (outcomes: InstallOutcome[]) => void;
  /** Fires after install, before env — used by `kf clone` for its keys report. */
  onAfterInstall?: (projectDir: string) => void | Promise<void>;
  onEnvWritten?: (env: EnvSetupResult, write: WriteEnvResult) => void;
  /** Resolve the open target when SetupOptions.openIn is undefined (CLI prompt). */
  resolveOpenTarget?: () => Promise<import('../shared/types.js').OpenTarget>;
  onLaunch?: (result: LaunchResult) => void;
}

/** Default Python strategy when none was chosen (dry-run / --json). */
const DEFAULT_PYTHON_STRATEGY: PythonEnvStrategy = 'venv';

/** A compact, stable summary of a stack for JSON / preview rendering. */
export interface StackSummary {
  type: string;
  manager?: string;
  strategy?: string;
}

function parenDetail(label: string): string | undefined {
  return label.match(/\(([^)]+)\)/)?.[1]?.trim();
}

/**
 * Reduce a DetectedStack to the `{ type, manager? , strategy? }` shape the
 * `--json` contract and the dry-run preview use. `pythonStrategy` is the chosen
 * (or defaulted) strategy for pip-installable Python stacks.
 */
export function summarizeStack(
  stack: DetectedStack,
  pythonStrategy: PythonEnvStrategy,
): StackSummary {
  if (stack.type === 'node') {
    return { type: 'node', manager: parenDetail(stack.label) ?? 'npm' };
  }
  if (stack.type.startsWith('python')) {
    // pip / pep517 stacks honour the chosen strategy; uv/poetry/pipenv are fixed.
    const strategy = stack.python ? pythonStrategy : parenDetail(stack.label) ?? 'pip';
    return { type: 'python', strategy };
  }
  const manager = parenDetail(stack.label);
  return manager ? { type: stack.type, manager } : { type: stack.type };
}

/** Human-ish one-liner for a stack, e.g. "node (npm)" / "python (venv)". */
export function stackLine(stack: DetectedStack, pythonStrategy: PythonEnvStrategy): string {
  const s = summarizeStack(stack, pythonStrategy);
  const detail = s.manager ?? s.strategy;
  return detail ? `${s.type} (${detail})` : s.type;
}

/** Apply the chosen Python strategy to any pip-installable stacks (mutates). */
function applyPythonStrategy(
  stacks: DetectedStack[],
  projectDir: string,
  strategy: PythonEnvStrategy,
  condaEnvName: string | undefined,
): void {
  for (const stack of stacks) {
    if (!stack.python) continue;
    stack.installCommands = buildPythonInstallCommands(strategy, stack.python.target, {
      dir: projectDir,
      condaEnvName,
    });
  }
}

async function buildDryRunPreview(
  options: SetupOptions,
  stacks: DetectedStack[],
  autoStacks: DetectedStack[],
  pythonStrategy: PythonEnvStrategy,
): Promise<DryRunPreview> {
  const stacksDetected = stacks.map((s) => stackLine(s, pythonStrategy));
  const installCommands = options.noInstall ? [] : autoStacks.flatMap((s) => s.installCommands);

  let envVars: DryRunEnvVar[] = [];
  if (!options.noEnv) {
    const example = readEnvExampleNames(options.projectDir);
    if (example.file && example.names.length > 0) {
      if (options.noVaultMatch) {
        // GUI flow: surface the declared names, don't match them here.
        envVars = example.names.map((name) => ({ name, source: 'would-prompt' as const }));
      } else if (options.resolveEnvVars) {
        const resolution = await options.resolveEnvVars(example.file, example.names);
        if (resolution) envVars = resolution.previewVars;
      } else {
        envVars = example.names.map((name) => ({ name, source: 'would-prompt' as const }));
      }
    }
  }

  const launchStep =
    options.openIn === 'none'
      ? null
      : options.openIn
        ? `open in ${options.openIn}`
        : 'prompt for open target';
  return { cloneStep: null, stacksDetected, installCommands, envVars, launchStep };
}

/**
 * Run the post-clone pipeline. See module header. `hooks` carries live UI
 * callbacks (no-ops if omitted). Returns a fully-populated {@link SetupResult}.
 */
export async function runSetup(options: SetupOptions, hooks: SetupHooks = {}): Promise<SetupResult> {
  const warnings: string[] = [];
  const pythonStrategy = options.pythonStrategy ?? DEFAULT_PYTHON_STRATEGY;

  // 1. Detect (read-only) — reuse caller's detection when provided.
  if (options.json) console.error('[PROGRESS] Detecting tech stack...');
  const stacks = options.stacks ?? detectStacks(options.projectDir);

  // 2. Apply the chosen Python strategy to pip stacks.
  applyPythonStrategy(stacks, options.projectDir, pythonStrategy, options.pythonEnvName);

  const autoStacks = stacks.filter((s) => s.autoRun && s.installCommands.length > 0);

  // --- Dry-run: plan only, populate the preview, touch nothing. ---
  if (options.dryRun) {
    const dryRunPreview = await buildDryRunPreview(options, stacks, autoStacks, pythonStrategy);
    return {
      projectDir: options.projectDir,
      stacks,
      installResults: [],
      envResult: null,
      launchResult: null,
      dryRunPreview,
      warnings,
      unresolvedEnvVars: [],
    };
  }

  // 3. Install.
  let installResults: InstallOutcome[] = [];
  if (!options.noInstall && autoStacks.length > 0) {
    if (options.json) console.error('[PROGRESS] Setting up packages (installing dependencies)...');
    hooks.onInstallStart?.(autoStacks);
    installResults = await runInstalls(autoStacks, options.projectDir, {
      onCommand: hooks.onInstallCommand,
      onAudit: hooks.onInstallAudit,
      silent: options.json,
    });
    hooks.onInstallOutcomes?.(installResults);
  }

  await hooks.onAfterInstall?.(options.projectDir);

  // 4. Env injection.
  let envResult: EnvSetupResult | null = null;
  let unresolvedEnvVars: string[] = [];
  if (!options.noEnv) {
    if (options.json) console.error('[PROGRESS] Plugging in keys...');
    const example = readEnvExampleNames(options.projectDir);
    if (example.file && example.names.length > 0) {
      if (options.noVaultMatch) {
        // GUI flow (§6): hand the declared names back unresolved. The caller
        // resolves them against the vault (via the daemon) and writes `.env`
        // itself with `kf write-env`. We deliberately write nothing here.
        unresolvedEnvVars = example.names;
      } else if (options.resolveEnvVars) {
        const resolution = await options.resolveEnvVars(example.file, example.names);
        if (resolution) {
          const write = await writeEnv(options.projectDir, resolution.resolved);
          envResult = {
            varsTotal: example.names.length,
            varsFromVault: resolution.fromVault.length,
            varsPrompted: resolution.prompted.length,
            varsSkipped: resolution.skipped.length,
            envPath: write.envPath,
            gitignoreUpdated: write.gitignoreUpdated,
            machineLocalInjected: resolution.machineLocalInjected,
            machineLocalSkipped: resolution.machineLocalSkipped,
            mergeMode: resolution.mergeMode,
          };
          for (const name of resolution.skipped) {
            warnings.push(`${name} was not set — no value provided`);
          }
          hooks.onEnvWritten?.(envResult, write);
        }
        // resolution === null → user declined env injection; leave envResult null.
      } else {
        // No resolver (e.g. a test harness): hand the names back to the caller.
        unresolvedEnvVars = example.names;
      }
    }
  }

  // 5. Launch. openIn omitted → ask the CLI (keeps the prompt at the end).
  let target = options.openIn;
  if (target === undefined) {
    target = hooks.resolveOpenTarget ? await hooks.resolveOpenTarget() : 'none';
  }
  let launchResult: LaunchResult | null = null;
  if (target !== 'none') {
    launchResult = await launchProject(options.projectDir, target);
    hooks.onLaunch?.(launchResult);
  }

  return {
    projectDir: options.projectDir,
    stacks,
    installResults,
    envResult,
    launchResult,
    dryRunPreview: null,
    warnings,
    unresolvedEnvVars,
  };
}
