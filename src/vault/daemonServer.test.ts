// Unit tests for the vault daemon's socket server (Phase 4 Step 1).
//
// These exercise every DaemonOp end-to-end over a REAL socket connection — the
// server is started in-process (no CLI, no Tauri) against an isolated vault via
// $KEYFORGE_CONFIG_DIR, exactly as Step 1's "done when" describes. Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { VaultEntry } from '../shared/types.js';

let socketCounter = 0;

/** A unique socket/pipe path per test (Windows pipes share a global namespace). */
function uniqueSocketPath(dir: string): string {
  socketCounter += 1;
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\keyforge-test-${process.pid}-${socketCounter}`;
  }
  return path.join(dir, `daemon-${socketCounter}.sock`);
}

interface Client {
  send(op: string, payload?: unknown): Promise<any>;
  sendRaw(raw: string): Promise<any>;
  close(): void;
}

function connect(socketPath: string): Promise<Client> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(socketPath);
    socket.setEncoding('utf8');
    let buffer = '';
    const pending = new Map<string, (res: any) => void>();
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      let nl: number;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (line.trim() === '') continue;
        const res = JSON.parse(line);
        const r = pending.get(res.id);
        if (r) {
          pending.delete(res.id);
          r(res);
        }
      }
    });
    socket.on('error', reject);
    let idc = 0;
    socket.once('connect', () =>
      resolve({
        send: (op, payload) =>
          new Promise((res) => {
            const id = `r${(idc += 1)}`;
            pending.set(id, res);
            socket.write(JSON.stringify({ id, op, payload }) + '\n');
          }),
        sendRaw: (raw) =>
          new Promise((res) => {
            pending.set('unknown', res);
            socket.write(raw + '\n');
          }),
        close: () => socket.destroy(),
      }),
    );
  });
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

/**
 * Spin up an isolated vault (password 'pw') with the given seed entries, start
 * the daemon server holding the derived key, run `fn` against a connected
 * client, then tear everything down.
 */
async function withDaemon(
  seed: Array<Omit<VaultEntry, 'id' | 'addedAt'>>,
  fn: (ctx: { client: Client; store: typeof import('./store.js'); ids: string[] }) => Promise<void>,
): Promise<void> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kf-daemon-'));
  const prev = process.env.KEYFORGE_CONFIG_DIR;
  process.env.KEYFORGE_CONFIG_DIR = dir;
  const { startDaemonServer } = await import('./daemonServer.js');
  const store = await import('./store.js');
  let handle: Awaited<ReturnType<typeof startDaemonServer>> | null = null;
  let client: Client | null = null;
  try {
    await store.initVault('pw');
    const ids: string[] = [];
    for (const e of seed) ids.push((await store.vaultAdd(e, 'pw')).id);

    const derivedKey = store.deriveVaultKey('pw');
    const socketPath = uniqueSocketPath(dir);
    handle = await startDaemonServer({ derivedKey, socketPath });
    client = await connect(socketPath);
    await fn({ client, store, ids });
  } finally {
    client?.close();
    if (handle) await handle.close();
    if (prev === undefined) delete process.env.KEYFORGE_CONFIG_DIR;
    else process.env.KEYFORGE_CONFIG_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
  }
}

test('vault.list returns entries without leaking values', async () => {
  await withDaemon([sampleEntry()], async ({ client }) => {
    const res = await client.send('vault.list', {});
    assert.equal(res.ok, true);
    assert.equal(res.result.length, 1);
    assert.equal(res.result[0].envVarName, 'OPENAI_API_KEY');
    assert.equal('value' in res.result[0], false, 'list must never include the value');
  });
});

test('vault.list filters by category', async () => {
  await withDaemon(
    [sampleEntry(), sampleEntry({ category: 'urls', type: 'custom', envVarName: 'API_URL', value: 'https://x', provider: null })],
    async ({ client }) => {
      const res = await client.send('vault.list', { category: 'urls' });
      assert.equal(res.result.length, 1);
      assert.equal(res.result[0].envVarName, 'API_URL');
    },
  );
});

test('vault.show returns the decrypted value', async () => {
  await withDaemon([sampleEntry()], async ({ client, ids }) => {
    const res = await client.send('vault.show', { id: ids[0] });
    assert.equal(res.ok, true);
    assert.equal(res.result.value, 'sk-secret-value-123');
  });
});

test('vault.get returns metadata only (no value)', async () => {
  await withDaemon([sampleEntry()], async ({ client, ids }) => {
    const res = await client.send('vault.get', { id: ids[0] });
    assert.equal(res.ok, true);
    assert.equal(res.result.id, ids[0]);
    assert.equal('value' in res.result, false);
  });
});

test('vault.add persists through the daemon and is readable back', async () => {
  await withDaemon([], async ({ client, store }) => {
    const added = await client.send('vault.add', sampleEntry({ envVarName: 'STRIPE_SECRET_KEY', type: 'stripe', provider: 'stripe', value: 'sk_live_abc' }));
    assert.equal(added.ok, true);
    assert.equal('value' in added.result, false);
    // The value really landed in the encrypted vault.
    const fromStore = await store.vaultGet(added.result.id, 'pw');
    assert.equal(fromStore?.value, 'sk_live_abc');
  });
});

test('vault.update changes a field', async () => {
  await withDaemon([sampleEntry()], async ({ client, ids }) => {
    const res = await client.send('vault.update', { id: ids[0], patch: { name: 'work' } });
    assert.equal(res.ok, true);
    assert.equal(res.result.name, 'work');
  });
});

test('vault.setDefault switches the default for a type', async () => {
  await withDaemon([sampleEntry({ name: 'a' }), sampleEntry({ name: 'b' })], async ({ client, store, ids }) => {
    const res = await client.send('vault.setDefault', { type: 'openai', id: ids[1] });
    assert.equal(res.ok, true);
    const def = await store.vaultGetDefault('openai', 'pw');
    assert.equal(def?.id, ids[1]);
  });
});

test('vault.delete removes an entry', async () => {
  await withDaemon([sampleEntry()], async ({ client, store, ids }) => {
    const res = await client.send('vault.delete', { id: ids[0] });
    assert.equal(res.ok, true);
    assert.equal(res.result.id, ids[0]);
    assert.equal((await store.vaultList(undefined, 'pw')).length, 0);
  });
});

test('vault.matchEnvVars resolves an exact match with its value', async () => {
  await withDaemon([sampleEntry()], async ({ client }) => {
    const res = await client.send('vault.matchEnvVars', { envVarNames: ['OPENAI_API_KEY', 'NOPE_TOKEN'] });
    assert.equal(res.ok, true);
    const [hit, miss] = res.result;
    assert.equal(hit.matched, true);
    assert.equal(hit.matchType, 'exact');
    assert.equal(hit.value, 'sk-secret-value-123', 'a match carries the value for write-env');
    assert.equal(miss.matched, false);
    assert.equal(miss.value, null);
  });
});

test('vault.classify works without touching the vault', async () => {
  await withDaemon([], async ({ client }) => {
    const res = await client.send('vault.classify', { name: 'DATABASE_URL', value: 'postgres://u:p@h/db' });
    assert.equal(res.ok, true);
    assert.equal(res.result.category, 'urls');
  });
});

test('a missing id yields a clean error response, not a crash', async () => {
  await withDaemon([], async ({ client }) => {
    const res = await client.send('vault.show', { id: 'does-not-exist' });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'VAULT_NOT_FOUND');
  });
});

test('an unknown op is rejected', async () => {
  await withDaemon([], async ({ client }) => {
    const res = await client.send('vault.nonsense', {});
    assert.equal(res.ok, false);
  });
});

test('malformed JSON yields a BAD_REQUEST response', async () => {
  await withDaemon([], async ({ client }) => {
    const res = await client.sendRaw('{not valid json');
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'BAD_REQUEST');
  });
});

test('shutdown responds ok and then stops accepting connections', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kf-daemon-'));
  const prev = process.env.KEYFORGE_CONFIG_DIR;
  process.env.KEYFORGE_CONFIG_DIR = dir;
  try {
    const { startDaemonServer } = await import('./daemonServer.js');
    const store = await import('./store.js');
    await store.initVault('pw');
    const socketPath = uniqueSocketPath(dir);
    const handle = await startDaemonServer({ derivedKey: store.deriveVaultKey('pw'), socketPath });
    const client = await connect(socketPath);
    const res = await client.send('shutdown', {});
    assert.equal(res.ok, true);
    assert.equal(res.result.stopped, true);
    client.close();
    await handle.close();
    // A fresh connection must now fail (server is gone).
    await assert.rejects(() => connect(socketPath));
  } finally {
    if (prev === undefined) delete process.env.KEYFORGE_CONFIG_DIR;
    else process.env.KEYFORGE_CONFIG_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});
