// Offline-safe tests for the validators. The real-key checks (✓ valid + latency
// against a live OpenAI/Anthropic/GitHub key) are a manual step per the spec.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateKey, canValidate } from './validate.js';

test('unknown provider returns a clean result, never throws', async () => {
  const r = await validateKey('not-a-provider', 'whatever');
  assert.equal(r.isValid, false);
  assert.equal(r.reason, 'No validator for this provider');
  assert.equal(r.latencyMs, 0);
  assert.ok(r.checkedAt);
});

test('canValidate reflects the supported provider set', () => {
  assert.equal(canValidate('openai'), true);
  assert.equal(canValidate('anthropic'), true);
  assert.equal(canValidate('github'), true);
  assert.equal(canValidate('stripe'), false);
  assert.equal(canValidate(null), false);
});
