import assert from 'node:assert/strict';
import { test } from 'node:test';

import { reviewProgress, unchangedEvidence } from './reviews.ts';

await test('carries matching quotes only and reports disjoint progress counts', () => {
  assert.equal(unchangedEvidence('Total: $5', 'Total: $5'), true);
  assert.equal(unchangedEvidence('Total: $5', 'Total: $6'), false);
  assert.equal(unchangedEvidence(null, null), false);
  assert.deepEqual(
    reviewProgress([
      { review: { decision: 'CORRECTED', carriedFrom: 'old-review' } },
      { review: { decision: 'APPROVED', carriedFrom: null } },
      { review: null },
    ]),
    { carriedOver: 1, approved: 1, corrected: 0, pending: 1 },
  );
});
