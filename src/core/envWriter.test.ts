// Tests for the .env writer + .gitignore protection.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeEnv } from './envWriter.js';
import type { ResolvedEnvVar } from '../shared/types.js';

function tmp(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'kf-envw-'));
}

const r = (name: string, value: string): ResolvedEnvVar => ({ name, value, source: 'vault' });

test('writes a fresh .env and creates .gitignore', async () => {
  const dir = tmp();
  try {
    const res = await writeEnv(dir, [r('OPENAI_API_KEY', 'sk-abc'), r('PORT', '3000')]);
    const env = readFileSync(path.join(dir, '.env'), 'utf8');
    assert.match(env, /OPENAI_API_KEY=sk-abc/);
    assert.match(env, /PORT=3000/);
    assert.deepEqual(res.written, ['OPENAI_API_KEY', 'PORT']);
    assert.equal(res.gitignoreUpdated, true);
    assert.match(readFileSync(path.join(dir, '.gitignore'), 'utf8'), /^\.env$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('preserves existing keys, appends only new ones', async () => {
  const dir = tmp();
  try {
    writeFileSync(path.join(dir, '.env'), 'EXISTING=keep-me\n');
    const res = await writeEnv(dir, [r('EXISTING', 'should-not-overwrite'), r('NEW', 'added')]);
    const env = readFileSync(path.join(dir, '.env'), 'utf8');
    assert.match(env, /EXISTING=keep-me/);
    assert.doesNotMatch(env, /should-not-overwrite/);
    assert.match(env, /NEW=added/);
    assert.deepEqual(res.written, ['NEW']);
    assert.ok(res.skipped.includes('EXISTING'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('does not duplicate .env in an already-covered .gitignore', async () => {
  const dir = tmp();
  try {
    writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n.env*\n');
    const res = await writeEnv(dir, [r('A', '1')]);
    assert.equal(res.gitignoreUpdated, false);
    const gi = readFileSync(path.join(dir, '.gitignore'), 'utf8');
    assert.equal(gi.match(/\.env/g)?.length, 1, '.env should not be appended again');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('quotes values that need it and skips empty values', async () => {
  const dir = tmp();
  try {
    const res = await writeEnv(dir, [r('SPACED', 'hello world'), r('EMPTY', '')]);
    const env = readFileSync(path.join(dir, '.env'), 'utf8');
    assert.match(env, /SPACED="hello world"/);
    assert.ok(res.skipped.includes('EMPTY'));
    assert.ok(!res.written.includes('EMPTY'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('writes nothing and no .gitignore when there is nothing to write', async () => {
  const dir = tmp();
  try {
    const res = await writeEnv(dir, [r('EMPTY', '')]);
    assert.equal(res.written.length, 0);
    assert.equal(res.gitignoreUpdated, false);
    assert.equal(existsSync(path.join(dir, '.gitignore')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
