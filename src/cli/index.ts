#!/usr/bin/env node
// KeyForge CLI entry point. Registers commands and runs the program.

import { Command } from 'commander';
import { runCloneCommand, type CloneCommandOptions } from './commands/clone.js';
import { ui } from './ui/output.js';

const program = new Command();

program
  .name('keyforge')
  .description('Clone any repo and get it running in seconds.')
  .version('0.1.0', '-v, --version');

// Bare form: `kf <repo-url>` (the primary Phase 1 flow).
program
  .argument('[repo-url]', 'Git repository URL to clone and set up')
  .option('-d, --dest <path>', 'Destination directory (skips the prompt)')
  .option('--open <target>', 'Open after setup: vscode | terminal | none')
  .option('--no-install', 'Detect stacks but skip running install commands')
  .action(async (repoUrl: string | undefined, options: CloneCommandOptions) => {
    if (!repoUrl) {
      program.help();
      return;
    }
    await runCloneCommand(repoUrl, options);
  });

// Explicit `clone` subcommand — same behaviour, forward-compatible with the
// fuller command set (keys, run, profile) planned for later phases.
program
  .command('clone')
  .argument('<repo-url>', 'Git repository URL to clone and set up')
  .option('-d, --dest <path>', 'Destination directory (skips the prompt)')
  .option('--open <target>', 'Open after setup: vscode | terminal | none')
  .option('--no-install', 'Detect stacks but skip running install commands')
  .action(async (repoUrl: string, options: CloneCommandOptions) => {
    await runCloneCommand(repoUrl, options);
  });

async function main(): Promise<void> {
  try {
    await program.parseAsync(process.argv);
  } catch (err) {
    // @inquirer throws this when the user hits Ctrl-C at a prompt.
    if (err instanceof Error && err.name === 'ExitPromptError') {
      ui.blank();
      ui.dim('Cancelled.');
      process.exitCode = 130;
      return;
    }
    ui.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}

void main();
