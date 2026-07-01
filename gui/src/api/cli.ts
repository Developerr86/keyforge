// Typed wrappers around the §6A one-shot `kf --json` Tauri commands.
// These never touch the vault — see api/vault.ts for daemon-backed calls.

import { invoke } from '@tauri-apps/api/core';
import type {
  CloneResult,
  DryRunResult,
  RunResult,
  WriteEnvResult,
} from '../types';

export async function cliVersion(): Promise<{ version: string }> {
  return invoke('cli_version');
}

/** `kf run <path> --json --dry-run --no-install --no-env` — detect only. */
export async function detectStacks(path: string): Promise<DryRunResult> {
  return invoke('detect_stacks', { path });
}

/** `kf clone <url> --json --dry-run --no-vault-match` — clone-plan preview. */
export async function cloneDryRun(repoUrl: string, dest: string): Promise<DryRunResult> {
  return invoke('clone_dry_run', { repoUrl, dest });
}

/** `kf clone <url> --json --no-vault-match --dest <dest> [--no-install]`. */
export async function cloneRepo(args: {
  repoUrl: string;
  dest: string;
  install: boolean;
}): Promise<CloneResult> {
  return invoke('clone_repo', args);
}

export async function cloneRepoStream(args: {
  repoUrl: string;
  dest: string;
  install: boolean;
}): Promise<CloneResult> {
  return invoke('clone_repo_stream', args);
}

export async function runGhCmd(args: string[]): Promise<any> {
  return invoke('run_gh_cmd', { args });
}

/** `kf run <path> --json --no-vault-match [--no-install]`. */
export async function runSetup(args: { path: string; install: boolean }): Promise<RunResult> {
  return invoke('run_setup', args);
}

/** `kf write-env --json` with the resolved name→value map on stdin. */
export async function writeEnv(
  projectDir: string,
  vars: { name: string; value: string }[],
): Promise<WriteEnvResult> {
  return invoke('write_env', { projectDir, vars });
}
