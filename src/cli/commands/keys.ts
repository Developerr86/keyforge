// `kf keys …` — compatibility aliases over the vault commands, preserving the
// original plan's muscle memory. All real logic lives in add.ts / vault.ts /
// the vault modules; these are thin wrappers.
//
//   kf keys add <name>     → kf add <name>
//   kf keys list           → kf vault api-keys --list
//   kf keys remove <name>  → delete vault entries by env var name
//   kf keys check          → validate all api-keys in the vault

import { runAddCommand } from './add.js';
import { runVaultCommand } from './vault.js';
import * as store from '../../vault/store.js';
import { validateKey, canValidate } from '../../vault/validate.js';
import type { VaultEntry } from '../../shared/types.js';
import { ui, emitJson } from '../ui/output.js';
import { ensureVaultUnlocked, unlockForJson } from '../vaultSession.js';
import { keysListEntryJson, errorEnvelope } from '../jsonView.js';
import { envelopeFromError } from '../commandUtil.js';
import { promptMenu, promptConfirmDelete } from '../ui/prompts.js';

function entryLabel(e: VaultEntry): string {
  return `${e.type}${e.name ? ` (${e.name})` : ''}`;
}

/** kf keys add [name] — delegates to `kf add` (which banners + prompts). */
export async function runKeysAdd(name?: string): Promise<void> {
  await runAddCommand(name);
}

/** kf keys list — delegates to `kf vault api-keys --list` (or --json). */
export async function runKeysList(json = false): Promise<void> {
  if (!json) {
    await runVaultCommand('api-keys', { list: true });
    return;
  }
  try {
    const entries = store.vaultExists() ? await store.vaultList('api-keys', unlockForJson()) : [];
    emitJson({ ok: true, command: 'keys list', entries: entries.map(keysListEntryJson) });
  } catch (err) {
    const { code, message } = envelopeFromError(err, 'VAULT');
    emitJson(errorEnvelope(code, message));
    process.exitCode = 1;
  }
}

/** kf keys check — validate every api-key with a known validator. */
export async function runKeysCheck(json = false): Promise<void> {
  if (json) {
    try {
      const key = unlockForJson();
      const keys = store.vaultExists()
        ? (await store.vaultList('api-keys', key)).filter((e) => canValidate(e.provider))
        : [];
      const results = [];
      for (const e of keys) {
        if (!e.provider) continue;
        const result = await validateKey(e.provider, e.value);
        await store.vaultUpdate(
          e.id,
          { isValid: result.isValid, lastValidated: result.checkedAt },
          key,
        );
        results.push({
          envVarName: e.envVarName,
          type: e.type,
          isValid: result.isValid,
          reason: result.reason,
          latencyMs: result.latencyMs,
          checkedAt: result.checkedAt,
        });
      }
      emitJson({ ok: true, command: 'keys check', results });
    } catch (err) {
      const { code, message } = envelopeFromError(err, 'VAULT');
      emitJson(errorEnvelope(code, message));
      process.exitCode = 1;
    }
    return;
  }

  ui.banner();
  const key = await ensureVaultUnlocked();
  const keys = (await store.vaultList('api-keys', key)).filter((e) => canValidate(e.provider));
  if (keys.length === 0) {
    ui.blank();
    ui.dim('No keys with a validator (OpenAI / Anthropic / GitHub) to check.');
    return;
  }
  ui.blank();
  ui.step(`Validating ${keys.length} key(s)`);
  for (const e of keys) {
    if (!e.provider) continue;
    const spinner = ui.spinner(`Validating ${entryLabel(e)}…`);
    const result = await validateKey(e.provider, e.value);
    await store.vaultUpdate(e.id, { isValid: result.isValid, lastValidated: result.checkedAt }, key);
    if (result.isValid) spinner.succeed(`${entryLabel(e)}  ${ui.label.dim(`valid (${result.latencyMs}ms)`)}`);
    else spinner.fail(`${entryLabel(e)}  invalid — ${result.reason}`);
  }
  ui.blank();
}

/** kf keys remove <name> — delete vault entries matching an env var name. */
export async function runKeysRemove(name?: string): Promise<void> {
  ui.banner();
  if (!name) {
    ui.error('Usage: kf keys remove <ENV_VAR_NAME>');
    process.exitCode = 1;
    return;
  }
  const key = await ensureVaultUnlocked();
  const matches = await store.vaultGetByEnvName(name, key);
  if (matches.length === 0) {
    ui.blank();
    ui.warn(`No vault entries with env var name "${name}".`);
    return;
  }

  let target = matches[0]!;
  if (matches.length > 1) {
    ui.blank();
    target = await promptMenu<VaultEntry>(
      `Multiple entries map to ${name} — which one?`,
      matches.map((e) => ({
        name: `${entryLabel(e)}  ${ui.label.dim('added ' + e.addedAt.slice(0, 10))}`,
        value: e,
      })),
    );
  }

  ui.blank();
  if (await promptConfirmDelete(`${target.envVarName} ${entryLabel(target)}`)) {
    await store.vaultDelete(target.id, key);
    ui.success('Deleted.');
  }
}
