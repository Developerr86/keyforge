// Terminal output helpers. The ONLY place Chalk/Ora styling lives so the rest
// of the CLI stays readable and the Core Engine stays presentation-free.

import chalk from 'chalk';
import ora, { type Ora } from 'ora';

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
