// Unit tests for the classification engine (Step 2). Run: npm test
//
// Rule 8: classify.ts must be tested before any CLI command is built on it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyVar, guessType, rankTypes, entropyPerChar } from './classify.js';
import type { VaultCategory } from '../shared/types.js';

// --- Category coverage ------------------------------------------------------

test('classifies clear API keys by name', () => {
  assert.equal(classifyVar('OPENAI_API_KEY', '').category, 'api-keys');
  assert.equal(classifyVar('STRIPE_SECRET_KEY', '').category, 'api-keys');
  assert.equal(classifyVar('JWT_SECRET', 'supersecretvalue').category, 'api-keys');
  assert.equal(classifyVar('AUTH_TOKEN', '').category, 'api-keys');
});

test('classifies API keys by value pattern with high confidence + provider', () => {
  const openai = classifyVar('SOME_KEY', 'sk-abcdefghijklmnopqrstuvwxyz0123');
  assert.equal(openai.category, 'api-keys');
  assert.equal(openai.type, 'openai');
  assert.equal(openai.confidence, 'high');

  const anthropic = classifyVar('KEY', 'sk-ant-abcdefghijklmnopqrstuvwxyz0123');
  assert.equal(anthropic.type, 'anthropic', 'sk-ant- must beat sk- (ordering)');
  assert.equal(anthropic.confidence, 'high');

  const gh = classifyVar('X', 'ghp_' + 'a'.repeat(36));
  assert.equal(gh.type, 'github');

  const stripe = classifyVar('X', 'sk_live_' + 'a'.repeat(24));
  assert.equal(stripe.type, 'stripe');
});

test('classifies URLs by value and by name', () => {
  assert.equal(classifyVar('DATABASE_URL', 'https://xyz.supabase.co').category, 'urls');
  assert.equal(classifyVar('REDIS_URL', 'redis://localhost:6379').category, 'urls');
  assert.equal(classifyVar('WEBHOOK_URL', '').category, 'urls');
  // Host-based service hint
  assert.equal(classifyVar('DATABASE_URL', 'https://xyz.supabase.co').type, 'supabase');
});

test('classifies paths and flags them machine-local', () => {
  const unixPath = classifyVar('UPLOAD_DIR', '/home/ashish/uploads');
  assert.equal(unixPath.category, 'paths');
  assert.equal(unixPath.isMachineLocal, true);

  const winPath = classifyVar('CERT_PATH', 'C:\\ssl\\certs\\ca.pem');
  assert.equal(winPath.category, 'paths');
  assert.equal(winPath.isMachineLocal, true);
});

test('classifies IDs (structured, not high-entropy)', () => {
  assert.equal(classifyVar('OPENAI_ORG_ID', 'org-abc123').category, 'ids');
  assert.equal(classifyVar('PROJECT_ID', 'proj_abc123').category, 'ids');
  assert.equal(classifyVar('OPENAI_ORG_ID', 'org-abc123').type, 'openai');
  // Regression: a short all-unique-char ID has high *per-char* entropy but is
  // still an ID, not config.
  assert.equal(classifyVar('OPENAI_ORG_ID', 'org-abc123def456').category, 'ids');
  assert.equal(classifyVar('WORKSPACE_ID', 'ws-9f8e7d6c5b4a').category, 'ids');
});

test('classifies config as the fallback', () => {
  assert.equal(classifyVar('NODE_ENV', 'production').category, 'config');
  assert.equal(classifyVar('PORT', '3000').category, 'config');
  assert.equal(classifyVar('LOG_LEVEL', 'info').category, 'config');
  assert.equal(classifyVar('FEATURE_DARK_MODE', 'true').category, 'config');
});

// --- Edge cases -------------------------------------------------------------

test('short IDs are not mistaken for secrets', () => {
  // Short, low-entropy, ID-named → ID, not api-key.
  assert.equal(classifyVar('CLIENT_ID', 'abc-123-def').category, 'ids');
});

test('a long random value with no name signal is a low-confidence api-key', () => {
  const r = classifyVar('MYSTERY', 'Zk9Qm2Xp7Lw4Rt8Yv3Nb6Hc1Df5Gs0Aa');
  assert.equal(r.category, 'api-keys');
  assert.equal(r.confidence, 'low');
});

test('URL values are not swallowed by the entropy heuristic', () => {
  const r = classifyVar('SERVICE', 'https://a1b2c3d4e5f6g7h8.example.com/x');
  assert.equal(r.category, 'urls');
});

test('JWT tokens classify as api-keys', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123';
  assert.equal(classifyVar('SUPABASE_KEY', jwt).category, 'api-keys');
  assert.equal(classifyVar('SUPABASE_KEY', jwt).type, 'supabase');
});

test('entropyPerChar is higher for random than repetitive strings', () => {
  assert.ok(entropyPerChar('aaaaaaaaaa') < 1);
  assert.ok(entropyPerChar('aB3xK9pQ2z') > 3);
});

// --- guessType --------------------------------------------------------------

test('guessType returns a provider for a clear key, null for noise', () => {
  const g = guessType('sk-ant-abcdefghijklmnopqrstuvwxyz0123');
  assert.equal(g?.type, 'anthropic');
  assert.equal(guessType('hello world this is just prose'), null);
  // Low-confidence high-entropy → null (ask the user)
  assert.equal(guessType('Zk9Qm2Xp7Lw4Rt8Yv3Nb6Hc1Df5Gs0Aa'), null);
});

// --- rankTypes --------------------------------------------------------------

test('rankTypes ranks prefix matches first and tolerates typos', () => {
  const r = rankTypes('open');
  assert.equal(r[0]?.type, 'openai');

  const typo = rankTypes('anthropc'); // missing an 'i'
  assert.ok(typo.some((t) => t.type === 'anthropic'));
});

test('rankTypes puts built-ins before user-defined at equal score', () => {
  const userTypes = [
    {
      id: 'u1',
      category: 'api-keys' as VaultCategory,
      name: 'openinternal',
      displayName: 'Open Internal',
      createdAt: '2025-01-01T00:00:00.000Z',
    },
  ];
  const r = rankTypes('open', undefined, userTypes);
  const openaiIdx = r.findIndex((t) => t.type === 'openai');
  const customIdx = r.findIndex((t) => t.type === 'openinternal');
  assert.ok(openaiIdx >= 0 && customIdx >= 0);
  assert.ok(openaiIdx < customIdx, 'built-in openai should rank before user type');
});

// --- Accuracy on a 30-var real-world fixture (Step 2 done condition: >=85%) --

test('classification accuracy on a 30-var fixture is >= 85%', () => {
  const fixture: Array<{ name: string; value: string; category: VaultCategory }> = [
    { name: 'OPENAI_API_KEY', value: 'sk-' + 'a'.repeat(40), category: 'api-keys' },
    { name: 'ANTHROPIC_API_KEY', value: 'sk-ant-' + 'a'.repeat(40), category: 'api-keys' },
    { name: 'GITHUB_TOKEN', value: 'ghp_' + 'a'.repeat(36), category: 'api-keys' },
    { name: 'STRIPE_SECRET_KEY', value: 'sk_live_' + 'a'.repeat(24), category: 'api-keys' },
    { name: 'GROQ_API_KEY', value: 'gsk_' + 'a'.repeat(52), category: 'api-keys' },
    { name: 'HF_TOKEN', value: 'hf_' + 'a'.repeat(34), category: 'api-keys' },
    { name: 'AWS_ACCESS_KEY_ID', value: 'AKIA' + 'A'.repeat(16), category: 'api-keys' },
    { name: 'JWT_SECRET', value: 'a-long-random-signing-secret-1234567', category: 'api-keys' },
    { name: 'SESSION_SECRET', value: 'another-signing-secret-value-9876', category: 'api-keys' },
    { name: 'TWILIO_AUTH_TOKEN', value: 'SK' + 'a'.repeat(32), category: 'api-keys' },
    { name: 'DATABASE_URL', value: 'postgres://u:p@localhost:5432/db', category: 'urls' },
    { name: 'REDIS_URL', value: 'redis://localhost:6379', category: 'urls' },
    { name: 'MONGO_URI', value: 'mongodb+srv://u:p@cluster.mongodb.net', category: 'urls' },
    { name: 'SUPABASE_URL', value: 'https://xyz.supabase.co', category: 'urls' },
    { name: 'WEBHOOK_URL', value: 'https://hooks.example.com/abc', category: 'urls' },
    { name: 'NEXT_PUBLIC_API_BASE_URL', value: 'https://api.myapp.com', category: 'urls' },
    { name: 'UPLOAD_DIR', value: '/var/data/uploads', category: 'paths' },
    { name: 'CERT_PATH', value: '/etc/ssl/certs/ca.pem', category: 'paths' },
    { name: 'CONFIG_FILE', value: './config/app.json', category: 'paths' },
    { name: 'LOG_DIR', value: 'C:\\logs\\app', category: 'paths' },
    { name: 'OPENAI_ORG_ID', value: 'org-abc123def456', category: 'ids' },
    { name: 'PROJECT_ID', value: 'proj_abc123', category: 'ids' },
    { name: 'WORKSPACE_ID', value: 'ws-001', category: 'ids' },
    { name: 'TENANT_ID', value: 'acme', category: 'ids' },
    { name: 'NODE_ENV', value: 'production', category: 'config' },
    { name: 'PORT', value: '3000', category: 'config' },
    { name: 'LOG_LEVEL', value: 'info', category: 'config' },
    { name: 'MAX_RETRIES', value: '3', category: 'config' },
    { name: 'FEATURE_DARK_MODE', value: 'true', category: 'config' },
    { name: 'DEBUG', value: 'false', category: 'config' },
  ];

  let correct = 0;
  const misses: string[] = [];
  for (const { name, value, category } of fixture) {
    const got = classifyVar(name, value).category;
    if (got === category) correct++;
    else misses.push(`${name}: expected ${category}, got ${got}`);
  }
  const accuracy = correct / fixture.length;
  assert.ok(accuracy >= 0.85, `accuracy ${(accuracy * 100).toFixed(1)}% < 85%\n${misses.join('\n')}`);
});
