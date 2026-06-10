// Tests for the security-critical leaked-value heuristic in `kf add`.
// The interactive flows (A–D) are verified manually in a real terminal per the
// Phase 2 spec; this covers the part that must not regress: never treating a
// real secret passed as an argument as a type (Security Rule 5).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksLikeLeakedValue } from './add.js';

test('real secret values are detected as leaked (and will be discarded)', () => {
  assert.equal(looksLikeLeakedValue('sk-' + 'a'.repeat(40)), true);
  assert.equal(looksLikeLeakedValue('sk-ant-' + 'a'.repeat(40)), true);
  assert.equal(looksLikeLeakedValue('ghp_' + 'a'.repeat(36)), true);
  assert.equal(looksLikeLeakedValue('AKIA' + 'A'.repeat(16)), true);
  // long opaque string with no provider match
  assert.equal(looksLikeLeakedValue('Zk9Qm2Xp7Lw4Rt8Yv3Nb6Hc1Df5Gs0Aa'), true);
});

test('plain type names are NOT treated as leaked values', () => {
  assert.equal(looksLikeLeakedValue('openai'), false);
  assert.equal(looksLikeLeakedValue('anthropic'), false);
  assert.equal(looksLikeLeakedValue('my-company-internal'), false);
  assert.equal(looksLikeLeakedValue('supabase'), false);
});
