// Tests for Python not-on-path probing (Phase 3 §3e).
//
// These drive checkTool('python') with Python faked off PATH (via the
// KEYFORGE_FAKE_MISSING_TOOLS seam) and probe locations redirected to a temp
// dir (via LOCALAPPDATA / SystemDrive / USERPROFILE / HOME overrides), so they
// are deterministic regardless of whether Python is installed on the runner.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkTool, isWindowsStorePythonStub } from './tools.js';

const ENV_KEYS = [
  'KEYFORGE_FAKE_MISSING_TOOLS',
  'LOCALAPPDATA',
  'SystemDrive',
  'USERPROFILE',
  'HOME',
] as const;

/** Run `fn` with env overrides applied, restoring the prior environment after. */
async function withEnv(
  overrides: Partial<Record<(typeof ENV_KEYS)[number], string>>,
  fn: () => Promise<void>,
): Promise<void> {
  const saved = new Map<string, string | undefined>();
  for (const k of ENV_KEYS) saved.set(k, process.env[k]);
  try {
    for (const k of ENV_KEYS) delete process.env[k];
    for (const [k, v] of Object.entries(overrides)) process.env[k] = v;
    // Always fake Python off PATH so the probe branch is exercised.
    process.env.KEYFORGE_FAKE_MISSING_TOOLS = 'python,py,python3';
    await fn();
  } finally {
    for (const k of ENV_KEYS) {
      const v = saved.get(k);
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

function tmp(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'kf-tools-'));
}

test('python: not-on-path when found in a Windows install location', async () => {
  const dir = tmp();
  try {
    const pyDir = path.join(dir, 'Programs', 'Python', 'Python311');
    mkdirSync(pyDir, { recursive: true });
    writeFileSync(path.join(pyDir, 'python.exe'), 'binary');
    await withEnv({ LOCALAPPDATA: dir, SystemDrive: dir }, async () => {
      const check = await checkTool('python', 'win32');
      assert.equal(check.status, 'not-on-path');
      assert.equal(check.foundAt, path.join(pyDir, 'python.exe'));
      assert.match(check.hint, /PATH/);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('python: Store stub alone is treated as missing with winget guidance', async () => {
  const dir = tmp();
  try {
    const appsDir = path.join(dir, 'Microsoft', 'WindowsApps');
    mkdirSync(appsDir, { recursive: true });
    writeFileSync(path.join(appsDir, 'python.exe'), ''); // 0-byte redirect stub
    await withEnv({ LOCALAPPDATA: dir, SystemDrive: dir }, async () => {
      const check = await checkTool('python', 'win32');
      assert.equal(check.status, 'missing');
      assert.match(check.hint, /winget install Python\.Python\.3/);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('python: missing when nothing is found anywhere', async () => {
  const dir = tmp();
  try {
    await withEnv({ LOCALAPPDATA: dir, SystemDrive: dir }, async () => {
      const check = await checkTool('python', 'win32');
      assert.equal(check.status, 'missing');
      assert.match(check.hint, /python\.org/);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('python: not-on-path via a POSIX shim location (~/.local/bin)', async () => {
  const dir = tmp();
  try {
    const binDir = path.join(dir, '.local', 'bin');
    mkdirSync(binDir, { recursive: true });
    writeFileSync(path.join(binDir, 'python3'), '#!/bin/sh');
    await withEnv({ USERPROFILE: dir, HOME: dir }, async () => {
      const check = await checkTool('python', 'linux');
      assert.equal(check.status, 'not-on-path');
      assert.equal(check.foundAt, path.join(binDir, 'python3'));
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('isWindowsStorePythonStub: 0-byte file is a stub, absent file is not', async () => {
  const dir = tmp();
  try {
    const stub = path.join(dir, 'python.exe');
    writeFileSync(stub, '');
    assert.equal(await isWindowsStorePythonStub(stub), true);
    assert.equal(await isWindowsStorePythonStub(path.join(dir, 'nope.exe')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
