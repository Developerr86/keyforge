// Unit tests for the encrypted vault store (Step 3). Run: npm test
//
// Rule 9: store.ts must be tested before any CLI command is built on it.
// Each test runs against an isolated temp dir via $KEYFORGE_CONFIG_DIR so the
// real ~/.config/keyforge vault is never touched.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { VaultEntry } from '../shared/types.js';
import { VaultLockError } from '../shared/errors.js';

/** Run `fn` against a fresh isolated config dir, then clean up. */
async function withVault(fn: (store: typeof import('./store.js')) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kf-vault-'));
  const prev = process.env.KEYFORGE_CONFIG_DIR;
  process.env.KEYFORGE_CONFIG_DIR = dir;
  try {
    // Fresh module instance is unnecessary — store reads the env var at call time.
    const store = await import('./store.js');
    await fn(store);
  } finally {
    if (prev === undefined) delete process.env.KEYFORGE_CONFIG_DIR;
    else process.env.KEYFORGE_CONFIG_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
  }
}

function sampleEntry(over: Partial<VaultEntry> = {}): Omit<VaultEntry, 'id' | 'addedAt'> {
  return {
    category: 'api-keys',
    type: 'openai',
    name: null,
    envVarName: 'OPENAI_API_KEY',
    value: 'sk-secret-value-123',
    provider: 'openai',
    isDefault: false,
    isMachineLocal: false,
    lastValidated: null,
    isValid: null,
    tags: [],
    ...over,
  };
}

test('add → list → get round-trip preserves the value', async () => {
  await withVault(async (store) => {
    await store.initVault('hunter2');
    const added = await store.vaultAdd(sampleEntry(), 'hunter2');
    assert.ok(added.id);
    assert.equal(added.value, 'sk-secret-value-123');

    const got = await store.vaultGet(added.id, 'hunter2');
    assert.equal(got?.value, 'sk-secret-value-123');

    const list = await store.vaultList(undefined, 'hunter2');
    assert.equal(list.length, 1);
  });
});

test('vault file on disk is encrypted, not plaintext', async () => {
  await withVault(async (store) => {
    await store.initVault('hunter2');
    await store.vaultAdd(sampleEntry(), 'hunter2');
    const blob = readFileSync(path.join(process.env.KEYFORGE_CONFIG_DIR!, 'vault.enc'));
    assert.ok(!blob.toString('utf8').includes('sk-secret-value-123'), 'value leaked in plaintext');
    assert.ok(!blob.toString('utf8').includes('OPENAI_API_KEY'), 'env name leaked in plaintext');
  });
});

test('wrong master password throws VaultLockError', async () => {
  await withVault(async (store) => {
    await store.initVault('correct-horse');
    await store.vaultAdd(sampleEntry(), 'correct-horse');
    await assert.rejects(() => store.vaultList(undefined, 'wrong-password'), VaultLockError);
  });
});

test('machine-key fallback works with no master password', async () => {
  await withVault(async (store) => {
    await store.initVault(null);
    assert.equal(store.isMasterPasswordSet(), false);
    const added = await store.vaultAdd(sampleEntry());
    const got = await store.vaultGet(added.id);
    assert.equal(got?.value, 'sk-secret-value-123');
  });
});

test('default management: first entry is default, setDefault switches it', async () => {
  await withVault(async (store) => {
    await store.initVault(null);
    const first = await store.vaultAdd(sampleEntry({ name: 'personal' }));
    assert.equal(first.isDefault, true, 'first entry of a type is default');

    const second = await store.vaultAdd(sampleEntry({ name: 'work' }));
    assert.equal(second.isDefault, false);

    await store.vaultSetDefault('openai', second.id);
    const def = await store.vaultGetDefault('openai');
    assert.equal(def?.id, second.id);
    assert.equal(def?.name, 'work');
  });
});

test('deleting the default promotes another entry of the type', async () => {
  await withVault(async (store) => {
    await store.initVault(null);
    const first = await store.vaultAdd(sampleEntry({ name: 'personal' }));
    await store.vaultAdd(sampleEntry({ name: 'work' }));
    await store.vaultDelete(first.id); // first was default
    const def = await store.vaultGetDefault('openai');
    assert.ok(def, 'a remaining entry should be promoted to default');
    assert.equal(def?.name, 'work');
  });
});

test('vaultGetByEnvName returns all entries with that env var name (case-insensitive)', async () => {
  await withVault(async (store) => {
    await store.initVault(null);
    await store.vaultAdd(sampleEntry({ name: 'a' }));
    await store.vaultAdd(sampleEntry({ name: 'b' }));
    const matches = await store.vaultGetByEnvName('openai_api_key');
    assert.equal(matches.length, 2);
  });
});

test('user-defined types CRUD and dedup', async () => {
  await withVault(async (store) => {
    await store.initVault(null);
    const t = await store.addUserType({
      category: 'api-keys',
      name: 'acme-internal',
      displayName: 'Acme Internal',
    });
    assert.ok(t.id);
    const again = await store.addUserType({
      category: 'api-keys',
      name: 'acme-internal',
      displayName: 'Acme Internal',
    });
    assert.equal(again.id, t.id, 'duplicate type should not create a second');
    const all = await store.getUserTypes();
    assert.equal(all.length, 1);
  });
});

test('vaultUpdate cannot change id or addedAt', async () => {
  await withVault(async (store) => {
    await store.initVault(null);
    const e = await store.vaultAdd(sampleEntry());
    const updated = await store.vaultUpdate(e.id, {
      name: 'renamed',
      id: 'hacked',
      addedAt: '1999-01-01T00:00:00.000Z',
    } as Partial<VaultEntry>);
    assert.equal(updated.id, e.id);
    assert.equal(updated.addedAt, e.addedAt);
    assert.equal(updated.name, 'renamed');
  });
});

test('file permissions are 0600 on the vault (POSIX only)', async () => {
  await withVault(async (store) => {
    await store.initVault(null);
    await store.vaultAdd(sampleEntry());
    if (process.platform === 'win32') return; // documented limitation
    const { statSync } = await import('node:fs');
    const mode = statSync(path.join(process.env.KEYFORGE_CONFIG_DIR!, 'vault.enc')).mode & 0o777;
    assert.equal(mode, 0o600);
  });
});
