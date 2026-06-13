// Bridges the CLI prompts to the vault store's master-password handling.
//
// This is the ONLY place that resolves a master password for a command. The
// password is returned to the caller to thread through store operations for the
// duration of a single command — never cached to disk or across commands
// (Security Rule 6). The vault store itself stays prompt-free (Rule 1).

import * as store from '../vault/store.js';
import { VaultLockError, MissingInputError } from '../shared/errors.js';
import { ui } from './ui/output.js';
import {
  promptFirstRunMasterPassword,
  promptMasterPassword,
} from './ui/prompts.js';

/**
 * The unlock token to pass to store operations: a master password string, or
 * null when the vault uses the machine-key fallback.
 */
export type VaultKey = string | null;

const MAX_ATTEMPTS = 3;

/**
 * Ensure the vault exists and is unlocked, running first-run setup if needed.
 * Returns the key to thread through this command's store calls.
 */
export async function ensureVaultUnlocked(): Promise<VaultKey> {
  // First run — set up the vault.
  if (!store.vaultExists()) {
    ui.blank();
    ui.step('Setting up your vault');
    const chosen = await promptFirstRunMasterPassword();
    await store.initVault(chosen);
    if (chosen) ui.success('Vault created and protected with your master password.');
    else ui.success('Vault created (machine-key encryption).');
    return chosen;
  }

  // Machine-key vault — nothing to unlock.
  if (!store.isMasterPasswordSet()) return null;

  // Password-protected — prompt and verify by attempting a read.
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const pw = await promptMasterPassword();
    try {
      await store.vaultList(undefined, pw); // throws VaultLockError on wrong password
      return pw;
    } catch (err) {
      if (err instanceof VaultLockError) {
        ui.error(`Wrong master password.${attempt < MAX_ATTEMPTS ? ' Try again.' : ''}`);
        continue;
      }
      throw err;
    }
  }
  throw new VaultLockError('Could not unlock the vault after several attempts.');
}

/**
 * Non-interactive unlock for --json mode. Returns null for a machine-key vault
 * (or no vault). Throws MissingInputError for a password-protected vault, since
 * --json cannot prompt for the master password (Phase 3 Rule 7).
 */
export function unlockForJson(): VaultKey {
  if (!store.vaultExists()) return null;
  if (store.isMasterPasswordSet()) {
    throw new MissingInputError(
      'The vault is password-protected and cannot be unlocked in --json mode.',
    );
  }
  return null;
}
