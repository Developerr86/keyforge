// Multi-language install runner. Pure Core Engine: it streams subprocess
// output through callbacks rather than writing to the console directly.

import { execa } from 'execa';
import type { DetectedStack, InstallOutcome } from '../shared/types.js';
import { InstallError } from '../shared/errors.js';

export interface InstallHooks {
  /** Called before a stack's commands run. */
  onStackStart?: (stack: DetectedStack) => void;
  /** Called before each individual command. */
  onCommand?: (stack: DetectedStack, command: string) => void;
  /** Called after a stack finishes (success or failure). */
  onStackEnd?: (outcome: InstallOutcome) => void;
  /** Called when an npm audit reports vulnerabilities (before fixing). */
  onAudit?: (stack: DetectedStack, vulnerabilities: number) => void;
  /** Whether to suppress standard output (e.g. for --json mode). */
  silent?: boolean;
}

/**
 * Run `npm audit` in `cwd`; if vulnerabilities are found, run `npm audit fix`.
 * Returns the count found (before fixing) and whether a fix was attempted.
 * Never throws — auditing is best-effort and must not fail the setup.
 */
async function npmAuditAndFix(
  stack: DetectedStack,
  cwd: string,
  hooks: InstallHooks,
): Promise<{ vulnerabilities: number; fixAttempted: boolean }> {
  let vulnerabilities = 0;
  try {
    // `npm audit` exits non-zero when vulns exist, so don't reject on that.
    const res = await execa('npm audit --json', { cwd, shell: true, reject: false });
    const parsed = JSON.parse(res.stdout || '{}') as {
      metadata?: { vulnerabilities?: { total?: number } };
    };
    vulnerabilities = parsed.metadata?.vulnerabilities?.total ?? 0;
  } catch {
    // Couldn't read/parse audit output — treat as nothing to fix.
    return { vulnerabilities: 0, fixAttempted: false };
  }

  if (vulnerabilities === 0) return { vulnerabilities: 0, fixAttempted: false };

  hooks.onAudit?.(stack, vulnerabilities);
  hooks.onCommand?.(stack, 'npm audit fix');
  try {
    await execa('npm audit fix', { cwd, shell: true, stdio: hooks.silent ? ['ignore', process.stderr, process.stderr] : 'inherit' });
  } catch {
    // `npm audit fix` can exit non-zero when some issues need --force; that's
    // fine — we deliberately don't auto-apply breaking fixes. Output is shown.
  }
  return { vulnerabilities, fixAttempted: true };
}

function explainSpawnError(command: string, err: unknown): string {
  const e = err as { code?: string; shortMessage?: string; message?: string };
  const tool = command.split(/\s+/)[0] ?? command;
  if (e?.code === 'ENOENT') {
    return `Couldn't find "${tool}". Is it installed and on your PATH?`;
  }
  return e?.shortMessage ?? e?.message ?? String(err);
}

/**
 * Run every auto-runnable stack's install commands in `cwd`.
 * Failures are captured per-stack (we keep going) and returned, not thrown —
 * except that a stack with no runnable commands is simply skipped.
 */
export async function runInstalls(
  stacks: DetectedStack[],
  cwd: string,
  hooks: InstallHooks = {},
): Promise<InstallOutcome[]> {
  const outcomes: InstallOutcome[] = [];

  for (const stack of stacks) {
    if (!stack.autoRun || stack.installCommands.length === 0) continue;

    hooks.onStackStart?.(stack);
    let outcome: InstallOutcome = { stack, success: true };

    for (const command of stack.installCommands) {
      hooks.onCommand?.(stack, command);
      try {
        await execa(command, {
          cwd,
          shell: true,
          stdio: hooks.silent ? ['ignore', process.stderr, process.stderr] : 'inherit',
        });
      } catch (err) {
        outcome = {
          stack,
          success: false,
          error: `\`${command}\` failed: ${explainSpawnError(command, err)}`,
        };
        break; // Stop this stack's remaining commands; move to the next stack.
      }
    }

    // After a clean npm install, check for vulnerabilities and fix them.
    if (outcome.success && stack.npmAudit) {
      outcome = { ...outcome, audit: await npmAuditAndFix(stack, cwd, hooks) };
    }

    hooks.onStackEnd?.(outcome);
    outcomes.push(outcome);
  }

  return outcomes;
}

/**
 * Convenience: run installs and throw if *every* attempted stack failed.
 * Partial success is allowed (and reported via the returned outcomes).
 */
export async function runInstallsStrict(
  stacks: DetectedStack[],
  cwd: string,
  hooks: InstallHooks = {},
): Promise<InstallOutcome[]> {
  const outcomes = await runInstalls(stacks, cwd, hooks);
  const attempted = outcomes.length;
  const failed = outcomes.filter((o) => !o.success).length;
  if (attempted > 0 && failed === attempted) {
    throw new InstallError('All dependency installations failed. See the output above for details.');
  }
  return outcomes;
}
