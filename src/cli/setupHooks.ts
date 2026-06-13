// Shared live-output hooks for runSetup, used by both `kf clone` and `kf run`.
// In --json mode no hooks fire (all output is suppressed); the JSON body is
// emitted by the command from the returned SetupResult.

import type { SetupHooks } from '../core/setup.js';
import { ui } from './ui/output.js';
import { promptOpenTarget } from './ui/prompts.js';

export interface HookOptions {
  json: boolean;
  /** Optional clone-only step (the required-keys report) after install. */
  onAfterInstall?: () => void | Promise<void>;
}

export function buildInteractiveHooks(opts: HookOptions): SetupHooks {
  if (opts.json) return {};
  return {
    onInstallStart: () => {
      ui.blank();
      ui.step('Installing dependencies');
    },
    onInstallCommand: (stack, command) => {
      ui.blank();
      ui.info(ui.label.bold(`$ ${command}`) + ui.label.dim(`  · ${stack.label}`));
    },
    onInstallAudit: (_stack, vulns) => {
      ui.blank();
      ui.warn(`npm found ${vulns} vulnerability(ies) — running npm audit fix`);
    },
    onInstallOutcomes: (outcomes) => {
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
    },
    onAfterInstall: opts.onAfterInstall,
    onEnvWritten: (_env, write) => {
      if (write.written.length === 0) {
        ui.blank();
        ui.dim('No values to write to .env.');
        return;
      }
      ui.blank();
      ui.success(`Wrote .env  ${ui.label.dim(`(${write.written.length} value(s))`)}`);
      if (write.gitignoreUpdated) ui.success('Added .env to .gitignore');
      if (write.skipped.length > 0) {
        ui.dim(`  skipped ${write.skipped.length} (already present in .env or empty)`);
      }
    },
    resolveOpenTarget: () => {
      ui.blank();
      return promptOpenTarget();
    },
    onLaunch: (launch) => {
      if (launch.opened) ui.success(launch.message);
      else ui.warn(launch.message);
    },
  };
}
