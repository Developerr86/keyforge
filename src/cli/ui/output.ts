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

  label: chalk,
};
