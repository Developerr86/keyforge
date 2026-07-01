// Typed wrappers around the §6B daemon-backed Tauri commands. Every call here
// goes through the unlocked daemon socket — the vault is unlocked once per launch.

import { invoke } from '@tauri-apps/api/core';
import type {
  ClassificationResult,
  DaemonEntryView,
  DaemonMatchView,
  DaemonStatus,
  NewVaultEntry,
  ValidationResult,
  VaultCategory,
  DaemonScanEnvView,
} from '../types';

/** Shape an invoke() rejection takes for a daemon command (Result<_, ErrPayload>). */
export interface DaemonError {
  code: string;
  message: string;
}

export async function unlockVault(password: string): Promise<DaemonStatus> {
  return invoke('unlock_vault', { password });
}

export async function daemonStatus(): Promise<DaemonStatus> {
  return invoke('daemon_status');
}

export async function relockVault(): Promise<void> {
  return invoke('relock_vault');
}

/** Whether a vault file already exists — drives the first-run UI in UnlockScreen. */
export async function vaultExists(): Promise<boolean> {
  return invoke('vault_exists');
}

export async function isMasterPasswordSet(): Promise<boolean> {
  return invoke('is_master_password_set');
}

export async function changeMasterPassword(newPassword: string): Promise<void> {
  return invoke('vault_change_master_password', { newPassword });
}

export async function disableMasterPassword(): Promise<void> {
  return invoke('vault_disable_master_password');
}

export async function vaultReset(): Promise<void> {
  return invoke('vault_reset');
}

export async function vaultList(category?: VaultCategory): Promise<DaemonEntryView[]> {
  return invoke('vault_list', { category: category ?? null });
}

export async function vaultGet(id: string): Promise<DaemonEntryView | null> {
  return invoke('vault_get', { id });
}

export async function vaultShow(id: string): Promise<{ value: string }> {
  return invoke('vault_show', { id });
}

export async function vaultAdd(entry: NewVaultEntry): Promise<DaemonEntryView> {
  return invoke('vault_add', { entry });
}

export async function vaultUpdate(
  id: string,
  patch: Partial<DaemonEntryView>,
): Promise<DaemonEntryView> {
  return invoke('vault_update', { id, patch });
}

export async function vaultDelete(id: string): Promise<{ id: string }> {
  return invoke('vault_delete', { id });
}

export async function vaultSetDefault(entryType: string, id: string): Promise<unknown> {
  return invoke('vault_set_default', { entryType, id });
}

export async function vaultMatchEnvVars(envVarNames: string[]): Promise<DaemonMatchView[]> {
  return invoke('vault_match_env_vars', { envVarNames });
}

export async function vaultValidate(id: string): Promise<ValidationResult> {
  return invoke('vault_validate', { id });
}

export async function vaultClassify(name: string, value: string): Promise<ClassificationResult> {
  return invoke('vault_classify', { name, value });
}

export async function vaultScanEnv(dir: string): Promise<{ scannedFiles: string[], classified: DaemonScanEnvView[] }> {
  return invoke('vault_scan_env', { dir });
}
