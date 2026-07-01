// `kf vault [category]` — browse and manage the vault.
//
// Three-level navigation: categories → types → entries → entry actions.
// Implemented as nested menus (reliable across terminals) rather than raw
// single-key bindings. The value is never printed in full — only the Rule 6
// masked form, and only behind a master-password re-confirmation.

import { ui, emitJson } from '../ui/output.js';
import { ensureVaultUnlocked, unlockForJson, type VaultKey } from '../vaultSession.js';
import * as store from '../../vault/store.js';
import { validateKey, canValidate } from '../../vault/validate.js';
import { getProvider } from '../../core/providers.js';
import type { VaultCategory, VaultEntry } from '../../shared/types.js';
import { vaultEntryJson, errorEnvelope } from '../jsonView.js';
import { envelopeFromError } from '../commandUtil.js';
import {
  promptMenu,
  promptEditEntry,
  promptConfirmDelete,
  promptMasterPassword,
} from '../ui/prompts.js';

export interface VaultCommandOptions {
  list?: boolean;
  json?: boolean;
}

const CATEGORY_ORDER: VaultCategory[] = ['api-keys', 'urls', 'ids', 'config', 'paths'];
const CATEGORY_LABEL: Record<VaultCategory, string> = {
  'api-keys': 'API Keys',
  urls: 'URLs',
  ids: 'IDs',
  config: 'Config',
  paths: 'Paths',
};

const CATEGORY_ALIASES: Record<string, VaultCategory> = {
  'api-keys': 'api-keys', apikeys: 'api-keys', api: 'api-keys', keys: 'api-keys',
  key: 'api-keys', secrets: 'api-keys', secret: 'api-keys',
  urls: 'urls', url: 'urls',
  ids: 'ids', id: 'ids',
  config: 'config', configs: 'config',
  paths: 'paths', path: 'paths',
};

function normalizeCategory(input?: string): VaultCategory | undefined {
  if (!input) return undefined;
  return CATEGORY_ALIASES[input.toLowerCase()];
}

function pad(s: string, n: number): string {
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}

function displayType(type: string): string {
  return getProvider(type)?.displayName ?? type;
}

function entryLabel(e: VaultEntry): string {
  return `${displayType(e.type)}${e.name ? ` (${e.name})` : ''}`;
}

function shortDate(iso: string): string {
  return iso.slice(0, 10);
}

export async function runVaultCommand(
  categoryArg?: string,
  opts: VaultCommandOptions = {},
): Promise<void> {
  // --- Machine-readable output: no banner, no prompts, no value field. ---
  if (opts.json) {
    const cat = normalizeCategory(categoryArg);
    try {
      const entries = store.vaultExists() ? await store.vaultList(cat, unlockForJson()) : [];
      emitJson({
        ok: true,
        command: 'vault',
        category: cat ?? null,
        entries: entries.map(vaultEntryJson),
      });
    } catch (err) {
      const { code, message } = envelopeFromError(err, 'VAULT');
      emitJson(errorEnvelope(code, message));
      process.exitCode = 1;
    }
    return;
  }

  ui.banner();
  const key = await ensureVaultUnlocked();

  // Non-interactive list mode (used by the `kf keys list` alias).
  if (opts.list) {
    const cat = normalizeCategory(categoryArg);
    const entries = await store.vaultList(cat, key);
    printList(entries);
    return;
  }

  // Jump straight into a category if one was named.
  const startCat = normalizeCategory(categoryArg);
  if (categoryArg && !startCat) ui.warn(`Unknown category "${categoryArg}" — showing all.`);
  if (startCat) {
    await browseCategory(startCat, key);
    return;
  }

  await topLevel(key);
}

// --- Level 1: categories ----------------------------------------------------

async function topLevel(key: VaultKey): Promise<void> {
  for (;;) {
    const all = await store.vaultList(undefined, key);
    if (all.length === 0) {
      ui.blank();
      ui.dim('Your vault is empty. Add something with `kf add`.');
      return;
    }

    type Pick = { kind: 'cat'; cat: VaultCategory } | { kind: 'validate-all' } | { kind: 'quit' };
    const choices = [];
    for (const cat of CATEGORY_ORDER) {
      const es = all.filter((e) => e.category === cat);
      if (es.length === 0) continue;
      const unchecked = cat === 'api-keys' ? es.filter((e) => e.isValid === null).length : 0;
      const note =
        cat === 'paths'
          ? ui.label.dim('(machine-local)')
          : unchecked > 0
            ? ui.label.dim(`(${unchecked} unchecked)`)
            : '';
      choices.push({
        name: `${pad(CATEGORY_LABEL[cat], 12)} ${pad(`${es.length} ${es.length === 1 ? 'entry' : 'entries'}`, 12)} ${note}`,
        value: { kind: 'cat', cat } as Pick,
      });
    }
    choices.push({ name: ui.label.cyan('Validate all API keys'), value: { kind: 'validate-all' } as Pick });
    choices.push({ name: ui.label.dim('Quit'), value: { kind: 'quit' } as Pick });

    ui.blank();
    const pick = await promptMenu<Pick>('KeyForge Vault', choices);
    if (pick.kind === 'quit') return;
    if (pick.kind === 'validate-all') {
      await validateAll(key);
      continue;
    }
    await browseCategory(pick.cat, key);
  }
}

// --- Level 2: types within a category ---------------------------------------

async function browseCategory(cat: VaultCategory, key: VaultKey): Promise<void> {
  for (;;) {
    const entries = await store.vaultList(cat, key);
    if (entries.length === 0) {
      ui.blank();
      ui.dim(`No entries in ${CATEGORY_LABEL[cat]}.`);
      return;
    }

    const byType = new Map<string, VaultEntry[]>();
    for (const e of entries) {
      const list = byType.get(e.type) ?? [];
      list.push(e);
      byType.set(e.type, list);
    }

    type Pick = { kind: 'type'; type: string } | { kind: 'back' };
    const choices = [...byType.entries()].map(([type, es]) => {
      const badges = es.map((e) => ui.statusBadge(e.isValid)).join(ui.label.dim(' · '));
      return {
        name: `${pad(displayType(type), 14)} ${pad(`${es.length} ${es.length === 1 ? 'entry' : 'entries'}`, 11)} ${badges}`,
        value: { kind: 'type', type } as Pick,
      };
    });
    choices.push({ name: ui.label.dim('← Back'), value: { kind: 'back' } as Pick });

    ui.blank();
    const pick = await promptMenu<Pick>(CATEGORY_LABEL[cat], choices);
    if (pick.kind === 'back') return;
    await browseType(cat, pick.type, key);
  }
}

// --- Level 3: entries within a type -----------------------------------------

async function browseType(cat: VaultCategory, type: string, key: VaultKey): Promise<void> {
  for (;;) {
    const entries = (await store.vaultGetByType(type, key)).filter((e) => e.category === cat);
    if (entries.length === 0) return;

    type Pick = { kind: 'entry'; id: string } | { kind: 'back' };
    const choices = entries.map((e) => {
      const star = e.isDefault ? ui.label.yellow('★ ') : '  ';
      const name = e.name ?? ui.label.dim('(unnamed)');
      return {
        name: `${star}${pad(name, 12)} ${pad(e.envVarName, 22)} ${ui.label.dim('added ' + shortDate(e.addedAt))}  ${ui.statusBadge(e.isValid)}`,
        value: { kind: 'entry', id: e.id } as Pick,
      };
    });
    choices.push({ name: ui.label.dim('← Back'), value: { kind: 'back' } as Pick });

    ui.blank();
    ui.dim(`★ = default entry (used by kf clone auto-inject)`);
    const pick = await promptMenu<Pick>(`${displayType(type)} — ${CATEGORY_LABEL[cat]}`, choices);
    if (pick.kind === 'back') return;
    const deleted = await entryActions(pick.id, key);
    if (deleted && entries.length === 1) return; // last entry of the type gone
  }
}

// --- Level 4: actions on a single entry -------------------------------------

/** Returns true if the entry was deleted (so callers can refresh). */
async function entryActions(id: string, key: VaultKey): Promise<boolean> {
  for (;;) {
    const entry = await store.vaultGet(id, key);
    if (!entry) return true; // gone

    renderEntryDetail(entry);

    type Action = 'show' | 'default' | 'validate' | 'edit' | 'delete' | 'back';
    const actions: Array<{ name: string; value: Action }> = [
      { name: 'Show value (masked)', value: 'show' },
    ];
    if (!entry.isDefault) actions.push({ name: 'Set as default', value: 'default' });
    if (canValidate(entry.provider)) actions.push({ name: 'Validate now', value: 'validate' });
    actions.push({ name: 'Edit (name / env var / tags)', value: 'edit' });
    actions.push({ name: ui.label.red('Delete'), value: 'delete' });
    actions.push({ name: ui.label.dim('← Back'), value: 'back' });

    const action = await promptMenu<Action>('Action', actions);
    switch (action) {
      case 'show':
        await showValue(entry);
        break;
      case 'default':
        await store.vaultSetDefault(entry.type, entry.id, key);
        ui.success('Set as default.');
        break;
      case 'validate':
        await validateOne(entry, key);
        break;
      case 'edit': {
        const patch = await promptEditEntry(entry);
        await store.vaultUpdate(entry.id, patch, key);
        ui.success('Entry updated.');
        break;
      }
      case 'delete':
        if (await promptConfirmDelete(entryLabel(entry))) {
          await store.vaultDelete(entry.id, key);
          ui.success('Entry deleted.');
          return true;
        }
        break;
      case 'back':
        return false;
    }
  }
}

function renderEntryDetail(entry: VaultEntry): void {
  ui.title(entryLabel(entry));
  ui.info(`${ui.label.dim('Type:     ')} ${entry.type}`);
  ui.info(`${ui.label.dim('Provider: ')} ${entry.provider ?? '—'}`);
  ui.info(`${ui.label.dim('Env var:  ')} ${entry.envVarName}`);
  ui.info(`${ui.label.dim('Name:     ')} ${entry.name ?? ui.label.dim('(unnamed)')}`);
  ui.info(`${ui.label.dim('Default:  ')} ${entry.isDefault ? 'yes ' + ui.label.yellow('★') : 'no'}`);
  if (entry.isMachineLocal) ui.info(`${ui.label.dim('Scope:    ')} ${ui.label.yellow('machine-local')}`);
  ui.info(`${ui.label.dim('Added:    ')} ${shortDate(entry.addedAt)}`);
  ui.info(
    `${ui.label.dim('Validated:')} ${entry.lastValidated ? shortDate(entry.lastValidated) : 'never'}  ${ui.statusBadge(entry.isValid)}`,
  );
  if (entry.tags.length > 0) ui.info(`${ui.label.dim('Tags:     ')} ${entry.tags.join(', ')}`);
}

/** Reveal the masked value, gated behind a master-password re-confirmation. */
async function showValue(entry: VaultEntry): Promise<void> {
  if (store.isMasterPasswordSet()) {
    const pw = await promptMasterPassword();
    try {
      await store.vaultList(undefined, pw);
    } catch {
      ui.error('Wrong master password — value not shown.');
      return;
    }
  }
  ui.blank();
  ui.info(`  ${ui.mask(entry.value)}`);
}

// --- Validation -------------------------------------------------------------

async function validateOne(entry: VaultEntry, key: VaultKey): Promise<void> {
  if (!entry.provider) return;
  const spinner = ui.spinner(`Validating ${displayType(entry.type)}…`);
  const result = await validateKey(entry.provider, entry.value);
  await store.vaultUpdate(
    entry.id,
    { isValid: result.isValid, lastValidated: result.checkedAt },
    key,
  );
  if (result.isValid) spinner.succeed(`Valid  ${ui.label.dim(`(${result.latencyMs}ms)`)}`);
  else spinner.fail(`Invalid — ${result.reason}`);
}

async function validateAll(key: VaultKey): Promise<void> {
  const keys = (await store.vaultList('api-keys', key)).filter((e) => canValidate(e.provider));
  if (keys.length === 0) {
    ui.blank();
    ui.dim('No keys with a validator (OpenAI / Anthropic / GitHub) to check.');
    return;
  }
  ui.blank();
  ui.step(`Validating ${keys.length} key(s)`);
  for (const entry of keys) {
    await validateOne(entry, key);
  }
}

// --- Non-interactive list ---------------------------------------------------

function printList(entries: VaultEntry[]): void {
  ui.blank();
  if (entries.length === 0) {
    ui.dim('(no entries)');
    return;
  }
  for (const e of entries) {
    const star = e.isDefault ? ui.label.yellow('★') : ' ';
    ui.info(
      `${star} ${pad(e.type, 14)} ${pad(e.envVarName, 24)} ${pad(e.name ?? '', 10)} ${ui.statusBadge(e.isValid)}`,
    );
  }
}

export async function runVaultResetCommand(): Promise<void> {
  try {
    store.resetVault();
    emitJson({ ok: true, command: 'vault-reset' });
  } catch (err) {
    const { code, message } = envelopeFromError(err, 'VAULT');
    emitJson(errorEnvelope(code, message));
    process.exitCode = 1;
  }
}
