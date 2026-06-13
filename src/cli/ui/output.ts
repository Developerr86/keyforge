// Terminal output helpers. The ONLY place Chalk/Ora styling lives so the rest
// of the CLI stays readable and the Core Engine stays presentation-free.

import chalk from 'chalk';
import ora, { type Ora } from 'ora';
import type { DryRunPreview } from '../../shared/types.js';

export const ui = {
  banner(): void {
    console.log();
    console.log(chalk.bold.cyan('  KeyForge') + chalk.dim('  · clone → set up → go'));
    console.log();
  },

  step(message: string): void {
    console.log(chalk.bold.blue('▸ ') + chalk.bold(message));
  },

  info(message: string): void {
    console.log('  ' + message);
  },

  dim(message: string): void {
    console.log(chalk.dim('  ' + message));
  },

  success(message: string): void {
    console.log(chalk.green('  ✓ ') + message);
  },

  warn(message: string): void {
    console.log(chalk.yellow('  ! ') + message);
  },

  error(message: string): void {
    console.log(chalk.red('  ✗ ') + message);
  },

  blank(): void {
    console.log();
  },

  /** Start an Ora spinner with consistent styling. */
  spinner(text: string): Ora {
    return ora({ text, indent: 2 }).start();
  },

  /**
   * Mask a secret for display (Security Rule 6): first 4 + last 4 chars, the
   * middle replaced with • up to a total of 24 visible+masked chars. Values of
   * 8 chars or fewer are shown as a fixed run of dots.
   */
  mask(value: string): string {
    if (value.length <= 8) return '••••••••';
    const head = value.slice(0, 4);
    const tail = value.slice(-4);
    const midLen = Math.min(value.length - 8, 16); // cap total at 24
    return head + '•'.repeat(midLen) + tail;
  },

  /** Colored validation badge for a vault entry's isValid state. */
  statusBadge(isValid: boolean | null): string {
    if (isValid === true) return chalk.green('✓ valid');
    if (isValid === false) return chalk.red('✗ invalid');
    return chalk.dim('· unchecked');
  },

  /** A plain horizontal rule. */
  rule(): void {
    console.log(chalk.dim('  ─────────────────────────────────────────'));
  },

  /** A bold section title with a rule under it. */
  title(text: string): void {
    console.log();
    console.log('  ' + chalk.bold(text));
    console.log(chalk.dim('  ─────────────────────────────────────────'));
  },

  label: chalk,
};

const DRY_RULE = '────────────────────────────────────────────────────────';

/**
 * Render the dry-run preview (Phase 3 §3b). `header` is the command line being
 * previewed, e.g. "kf clone https://github.com/owner/repo" or "kf run /path".
 * Never called in --json mode; the call site guards it.
 */
export function renderDryRunPreview(preview: DryRunPreview, header: string): void {
  console.log();
  console.log('  ' + chalk.bold.cyan('KeyForge dry run') + chalk.dim(' — ' + header));
  console.log('  ' + chalk.dim(DRY_RULE));
  console.log();

  if (preview.cloneStep) {
    console.log('  ' + chalk.bold('Clone'));
    console.log('    ' + chalk.dim('→ ') + preview.cloneStep.wouldExecute);
    console.log();
  }

  console.log('  ' + chalk.bold('Stacks detected'));
  if (preview.stacksDetected.length === 0) {
    console.log('    ' + chalk.dim('→ (none detected here)'));
  } else {
    for (const s of preview.stacksDetected) console.log('    ' + chalk.dim('→ ') + s);
  }
  console.log();

  console.log('  ' + chalk.bold('Install commands'));
  if (preview.installCommands.length === 0) {
    console.log('    ' + chalk.dim('→ (none — nothing to install or skipped)'));
  } else {
    for (const c of preview.installCommands) console.log('    ' + chalk.dim('→ ') + c);
  }
  console.log();

  console.log('  ' + chalk.bold(`Environment (${preview.envVars.length} var${preview.envVars.length === 1 ? '' : 's'})`));
  let machineLocalSeen = false;
  for (const v of preview.envVars) {
    const name = v.name.length >= 22 ? v.name : v.name + ' '.repeat(22 - v.name.length);
    let detail: string;
    if (v.source === 'vault') detail = chalk.green('vault match ✓') + chalk.dim(`  (${v.vaultType ?? ''})`);
    else if (v.source === 'existing') detail = chalk.dim('already set ·   keep existing');
    else detail = chalk.dim('no match  ·    would prompt');
    const ml = v.machineLocal ? chalk.yellow('  (machine-local)') : '';
    if (v.machineLocal) machineLocalSeen = true;
    console.log('    ' + name + ' ' + detail + ml);
  }
  if (machineLocalSeen) {
    console.log('    ' + chalk.yellow('Would prompt: inject machine-local paths?'));
  }
  console.log();

  console.log('  ' + chalk.bold('Post-setup'));
  console.log('    ' + chalk.dim('→ ') + (preview.launchStep ?? 'do not open'));
  console.log();

  console.log('  ' + chalk.dim(DRY_RULE));
  console.log('  ' + chalk.dim('Nothing was written. Run without --dry-run to execute.'));
  console.log();
}

/** Serialise a value as pretty JSON to stdout (the --json output channel). */
export function emitJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}
