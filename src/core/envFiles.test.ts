// Tests for the real-.env reader used by `kf fetch`. The interactive review/
// import flow is verified manually in a terminal per the spec.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseEnvFileContent, readProjectEnvFiles } from './envFiles.js';

test('parseEnvFileContent handles export, quotes, comments, and blanks', () => {
  const content = [
    '# a comment',
    '',
    'OPENAI_API_KEY=sk-abc123',
    'export DATABASE_URL="postgres://u:p@host/db"',
    "QUOTED_SINGLE='hello world'",
    'PORT=3000',
    'not a valid line',
    'WITH_HASH=value#notacomment',
  ].join('\n');
  const vars = parseEnvFileContent(content, '.env');
  const map = Object.fromEntries(vars.map((v) => [v.name, v.value]));
  assert.equal(map['OPENAI_API_KEY'], 'sk-abc123');
  assert.equal(map['DATABASE_URL'], 'postgres://u:p@host/db');
  assert.equal(map['QUOTED_SINGLE'], 'hello world');
  assert.equal(map['PORT'], '3000');
  assert.equal(map['WITH_HASH'], 'value#notacomment');
  assert.equal(vars.length, 5);
});

test('readProjectEnvFiles dedupes across files, first occurrence wins', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kf-env-'));
  try {
    writeFileSync(path.join(dir, '.env'), 'A=1\nB=2\nC=3\n');
    writeFileSync(path.join(dir, '.env.local'), 'B=override\nD=4\n');
    const scan = readProjectEnvFiles(dir);

    assert.deepEqual(scan.files, ['.env', '.env.local']);
    assert.equal(scan.vars.length, 4); // A, B, C, D
    assert.equal(scan.totalDuplicates, 1); // B appeared twice

    const b = scan.vars.find((v) => v.name === 'B');
    assert.equal(b?.value, '2', 'first occurrence (.env) wins over .env.local');
    assert.equal(b?.file, '.env');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readProjectEnvFiles returns empty scan when no env files exist', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kf-env-'));
  try {
    const scan = readProjectEnvFiles(dir);
    assert.equal(scan.files.length, 0);
    assert.equal(scan.vars.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
