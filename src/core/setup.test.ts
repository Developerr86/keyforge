// Tests for the shared setup pipeline (core/setup.ts).
//
// runSetup is driven with a stub resolveEnvVars callback so it is exercised
// without a vault or any CLI code. Install is skipped (noInstall) in the write
// tests to avoid spawning real package managers; the dry-run test asserts that
// nothing is written or run.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runSetup } from './setup.js';
import type { EnvResolution, ResolveEnvVars, SetupOptions } from '../shared/types.js';

function fixture(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kf-setup-'));
  writeFileSync(path.join(dir, 'package.json'), '{}');
  writeFileSync(path.join(dir, '.env.example'), 'OPENAI_API_KEY=\nSTRIPE_KEY=\n');
  return dir;
}

function stubResolver(overrides: Partial<EnvResolution> = {}): ResolveEnvVars {
  return async (exampleFile, names) => ({
    exampleFile,
    resolved: [{ name: 'OPENAI_API_KEY', value: 'sk-test', source: 'vault' }],
    prompted: [],
    fromVault: ['OPENAI_API_KEY'],
    skipped: ['STRIPE_KEY'],
    machineLocalInjected: false,
    machineLocalSkipped: [],
    mergeMode: false,
    previewVars: names.map((n) => ({
      name: n,
      source: n === 'OPENAI_API_KEY' ? ('vault' as const) : ('would-prompt' as const),
    })),
    ...overrides,
  });
}

function baseOptions(dir: string): SetupOptions {
  return {
    projectDir: dir,
    dryRun: false,
    json: false,
    noInstall: true, // avoid spawning real installs
    noEnv: false,
    openIn: 'none',
    resolveEnvVars: stubResolver(),
  };
}

test('dry-run: builds a preview and writes nothing', async () => {
  const dir = fixture();
  try {
    const result = await runSetup({ ...baseOptions(dir), noInstall: false, dryRun: true });
    const p = result.dryRunPreview;
    assert.ok(p, 'preview populated');
    assert.deepEqual(p.stacksDetected, ['node (npm)']);
    assert.ok(p.installCommands.includes('npm install'));
    assert.equal(p.envVars.length, 2);
    assert.equal(p.launchStep, null);
    // Nothing written or installed.
    assert.equal(existsSync(path.join(dir, '.env')), false);
    assert.equal(existsSync(path.join(dir, 'node_modules')), false);
    assert.equal(result.envResult, null);
    assert.deepEqual(result.installResults, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('normal mode: resolves env, writes .env, reports skipped as warnings', async () => {
  const dir = fixture();
  try {
    const result = await runSetup(baseOptions(dir));
    assert.ok(result.envResult);
    assert.equal(result.envResult.varsTotal, 2);
    assert.equal(result.envResult.varsFromVault, 1);
    assert.equal(result.envResult.varsSkipped, 1);
    const env = readFileSync(path.join(dir, '.env'), 'utf8');
    assert.match(env, /OPENAI_API_KEY=sk-test/);
    assert.doesNotMatch(env, /STRIPE_KEY/);
    assert.ok(result.warnings.some((w) => w.includes('STRIPE_KEY')));
    assert.deepEqual(result.installResults, []); // noInstall
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('noEnv: env step skipped entirely', async () => {
  const dir = fixture();
  try {
    const result = await runSetup({ ...baseOptions(dir), noEnv: true });
    assert.equal(result.envResult, null);
    assert.equal(existsSync(path.join(dir, '.env')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('machine-local injected flag is threaded from the resolution', async () => {
  const dir = fixture();
  try {
    const result = await runSetup({
      ...baseOptions(dir),
      resolveEnvVars: stubResolver({ machineLocalInjected: true, machineLocalSkipped: ['UPLOAD_DIR'] }),
    });
    assert.ok(result.envResult);
    assert.equal(result.envResult.machineLocalInjected, true);
    assert.deepEqual(result.envResult.machineLocalSkipped, ['UPLOAD_DIR']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('no resolver: declared example names are returned unresolved', async () => {
  const dir = fixture();
  try {
    const opts = baseOptions(dir);
    delete opts.resolveEnvVars;
    const result = await runSetup(opts);
    assert.deepEqual(result.unresolvedEnvVars, ['OPENAI_API_KEY', 'STRIPE_KEY']);
    assert.equal(result.envResult, null);
    assert.equal(existsSync(path.join(dir, '.env')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('noVaultMatch: resolver is ignored, names returned unresolved, no .env written', async () => {
  const dir = fixture();
  try {
    let resolverCalled = false;
    const result = await runSetup({
      ...baseOptions(dir),
      noVaultMatch: true,
      // A resolver IS supplied — noVaultMatch must take precedence and skip it.
      resolveEnvVars: async (exampleFile, names) => {
        resolverCalled = true;
        return stubResolver()(exampleFile, names);
      },
    });
    assert.equal(resolverCalled, false, 'noVaultMatch must not invoke the vault resolver');
    assert.deepEqual(result.unresolvedEnvVars, ['OPENAI_API_KEY', 'STRIPE_KEY']);
    assert.equal(result.envResult, null);
    assert.equal(existsSync(path.join(dir, '.env')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('noVaultMatch dry-run: preview lists every declared var as would-prompt', async () => {
  const dir = fixture();
  try {
    const result = await runSetup({
      ...baseOptions(dir),
      dryRun: true,
      noVaultMatch: true,
      resolveEnvVars: stubResolver(),
    });
    const p = result.dryRunPreview;
    assert.ok(p);
    assert.deepEqual(
      p.envVars,
      [
        { name: 'OPENAI_API_KEY', source: 'would-prompt' },
        { name: 'STRIPE_KEY', source: 'would-prompt' },
      ],
    );
    assert.equal(existsSync(path.join(dir, '.env')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
