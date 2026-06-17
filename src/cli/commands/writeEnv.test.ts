// Tests for the `kf write-env` payload parser (Phase 4 Step 2).
//
// The command's I/O (stdin → emitJson) is thin; the logic worth testing is the
// payload validation and that it maps onto core/envWriter.writeEnv correctly.
// The end-to-end .env writing itself is covered by core/envWriter.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseWriteEnvPayload } from './writeEnv.js';
import { MissingInputError } from '../../shared/errors.js';
import { writeEnv } from '../../core/envWriter.js';

test('parses a valid payload', () => {
  const p = parseWriteEnvPayload(
    JSON.stringify({ projectDir: '/tmp/x', vars: [{ name: 'A', value: '1' }] }),
  );
  assert.equal(p.projectDir, '/tmp/x');
  assert.deepEqual(p.vars, [{ name: 'A', value: '1' }]);
});

test('empty stdin is rejected', () => {
  assert.throws(() => parseWriteEnvPayload('   '), MissingInputError);
});

test('malformed JSON is rejected', () => {
  assert.throws(() => parseWriteEnvPayload('{nope'), MissingInputError);
});

test('missing projectDir is rejected', () => {
  assert.throws(() => parseWriteEnvPayload(JSON.stringify({ vars: [] })), MissingInputError);
});

test('non-array vars is rejected', () => {
  assert.throws(
    () => parseWriteEnvPayload(JSON.stringify({ projectDir: '/x', vars: 'nope' })),
    MissingInputError,
  );
});

test('a var with a non-string value is rejected', () => {
  assert.throws(
    () => parseWriteEnvPayload(JSON.stringify({ projectDir: '/x', vars: [{ name: 'A', value: 5 }] })),
    MissingInputError,
  );
});

test('parsed payload writes a real .env via envWriter', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kf-writeenv-'));
  try {
    const payload = parseWriteEnvPayload(
      JSON.stringify({
        projectDir: dir,
        vars: [
          { name: 'OPENAI_API_KEY', value: 'sk-abc' },
          { name: 'EMPTY', value: '' },
        ],
      }),
    );
    const result = await writeEnv(
      payload.projectDir,
      payload.vars.map((v) => ({ name: v.name, value: v.value, source: 'user-input' as const })),
    );
    assert.deepEqual(result.written, ['OPENAI_API_KEY']);
    assert.deepEqual(result.skipped, ['EMPTY']);
    const env = readFileSync(path.join(dir, '.env'), 'utf8');
    assert.match(env, /OPENAI_API_KEY=sk-abc/);
    assert.equal(existsSync(path.join(dir, '.gitignore')), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
