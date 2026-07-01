#!/usr/bin/env node
// KeyForge CLI entry point. Registers commands and runs the program.

import { Command } from 'commander';
import { runCloneCommand, type CloneCommandOptions } from './commands/clone.js';
import { runRunCommand, type RunCommandOptions } from './commands/run.js';
import { runAddCommand } from './commands/add.js';
import { runVaultCommand, runVaultResetCommand, type VaultCommandOptions } from './commands/vault.js';
import { runFetchCommand, type FetchCommandOptions } from './commands/fetch.js';
import { runKeysAdd, runKeysList, runKeysCheck, runKeysRemove } from './commands/keys.js';
import { runDaemonCommand, type DaemonCommandOptions } from './commands/daemon.js';
import { runWriteEnvCommand } from './commands/writeEnv.js';
import { ui } from './ui/output.js';
import { VERSION } from './version.js';

const program = new Command();

program
  .name('keyforge')
  .description('Clone any repo and get it running in seconds.')
  .version(VERSION, '-v, --version');

// Options after a subcommand (e.g. `kf run . --json`) belong to that subcommand,
// not the root — without this, the root consumes shared flags like --json/--dry-run.
program.enablePositionalOptions();

// Bare form: `kf <repo-url>` (the primary Phase 1 flow).
program
  .argument('[repo-url]', 'Git repository URL to clone and set up')
  .option('-d, --dest <path>', 'Destination directory (skips the prompt)')
  .option('--open <target>', 'Open after setup: vscode | terminal | none')
  .option('--no-install', 'Detect stacks but skip running install commands')
  .option('--dry-run', 'Preview what KeyForge would do without writing anything')
  .option('--json', 'Machine-readable JSON output (no prompts, no colour)')
  .option('--no-vault-match', 'Return required env var names instead of matching them against the vault')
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
  .option('--dry-run', 'Preview what KeyForge would do without writing anything')
  .option('--json', 'Machine-readable JSON output (no prompts, no colour)')
  .option('--no-vault-match', 'Return required env var names instead of matching them against the vault')
  .action(async (repoUrl: string, options: CloneCommandOptions) => {
    await runCloneCommand(repoUrl, options);
  });

// `kf run [path]` — run the setup pipeline on an existing local directory.
program
  .command('run')
  .description('Set up an existing local project (install + fill .env from vault)')
  .argument('[path]', 'Project directory (defaults to the current directory)')
  .option('--open <target>', 'Open after setup: vscode | terminal | none')
  .option('--no-install', 'Skip dependency installation (only do .env injection)')
  .option('--no-env', 'Skip .env injection (only run installs)')
  .option('--dry-run', 'Preview what KeyForge would do without writing anything')
  .option('--json', 'Machine-readable JSON output (no prompts, no colour)')
  .option('--no-vault-match', 'Return required env var names instead of matching them against the vault')
  .action(async (pathArg: string | undefined, options: RunCommandOptions) => {
    await runRunCommand(pathArg, options);
  });

// `kf add [type]` — add an entry to the vault. A value is never accepted as an
// argument; the optional second positional exists only so we can detect and
// reject a leaked value (see add.ts).
program
  .command('add')
  .description('Add a key, URL, id, config value, or path to your vault')
  .argument('[type]', 'The type to add (e.g. openai). Never pass the value here.')
  .argument('[value]', 'Discarded for security — values are entered at a hidden prompt')
  .action(async (type: string | undefined, value: string | undefined) => {
    await runAddCommand(type, value);
  });

// `kf vault [category]` — browse and manage the vault.
program
  .command('vault')
  .description('Browse and manage your vault')
  .argument('[category]', 'Jump to a category: api-keys | urls | ids | config | paths')
  .option('--list', 'Print entries non-interactively instead of browsing')
  .option('--json', 'Machine-readable JSON output (no values, no prompts)')
  .action(async (category: string | undefined, options: VaultCommandOptions) => {
    await runVaultCommand(category, options);
  });

// `kf vault-reset` — internal command to reset the vault.
program
  .command('vault-reset')
  .description('Reset the vault (deletes all data)')
  .option('--json', 'Machine-readable JSON output')
  .action(async () => {
    await runVaultResetCommand();
  });

// `kf fetch` — scan the current project's env files and import into the vault.
program
  .command('fetch')
  .description("Import an existing project's .env values into your vault")
  .option('-d, --dir <path>', 'Project directory to scan (defaults to cwd)')
  .option('--json', 'Machine-readable scan + classify output (no import, no values)')
  .action(async (options: FetchCommandOptions) => {
    await runFetchCommand(options);
  });

// `kf keys …` — compatibility aliases over the vault commands.
const keys = program.command('keys').description('Shortcuts for managing API keys in your vault');
keys
  .command('add')
  .argument('[name]', 'Type to add (e.g. openai). Never pass the value here.')
  .description('Add an API key (alias for `kf add`)')
  .action(async (name: string | undefined) => {
    await runKeysAdd(name);
  });
keys
  .command('list')
  .description('List stored API keys')
  .option('--json', 'Machine-readable JSON output (no values)')
  .action(async (options: { json?: boolean }) => {
    await runKeysList(options.json === true);
  });
keys
  .command('check')
  .description('Validate stored API keys against their providers')
  .option('--json', 'Machine-readable JSON output')
  .action(async (options: { json?: boolean }) => {
    await runKeysCheck(options.json === true);
  });
keys
  .command('remove')
  .argument('[name]', 'Env var name to remove (e.g. OPENAI_API_KEY)')
  .description('Remove a stored API key by env var name')
  .action(async (name: string | undefined) => {
    await runKeysRemove(name);
  });

// `kf daemon` — start the long-lived vault daemon (Phase 4). Reads the master
// password from stdin (never argv) and serves vault ops over a local socket.
program
  .command('daemon')
  .description('Start the background vault daemon (reads the master password from stdin)')
  .option('--socket <path>', 'Override the default socket/pipe path')
  .action(async (options: DaemonCommandOptions) => {
    await runDaemonCommand(options);
  });

// `kf write-env` — write .env from a name→value payload read on stdin (Phase 4).
// Values are NEVER accepted as arguments; the variadic positional exists only to
// detect and reject a leaked value.
program
  .command('write-env')
  .description('Write a project .env from a JSON name→value payload on stdin (GUI/automation)')
  .argument('[args...]', 'Unused — the payload is read from stdin; arguments are rejected')
  .option('--json', 'Machine-readable JSON output (always on for this command)')
  .action(async (args: string[]) => {
    await runWriteEnvCommand(args);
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
