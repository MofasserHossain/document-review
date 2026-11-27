import assert from 'node:assert/strict';
import { test } from 'node:test';

import { baselineVersion, reviewProgress, reviewState, unchangedEvidence } from './reviews.ts';

await test('labels a version in review until every field has a decision', () => {
  assert.equal(reviewState({ pending: 2 }), 'In review · 2 pending');
  assert.equal(reviewState({ pending: 1 }), 'In review · 1 pending');
  assert.equal(reviewState({ pending: 0 }), 'Review complete');
});

await test('compares a revision with the latest extracted earlier version', () => {
  const versions = [
    { id: 'v3', number: 3, status: 'QUEUED' },
    { id: 'v2', number: 2, status: 'FAILED' },
    { id: 'v1', number: 1, status: 'EXTRACTED' },
  ];
  assert.equal(baselineVersion(versions, 3)?.id, 'v1');
  assert.equal(baselineVersion(versions, 2)?.id, 'v1');
  assert.equal(baselineVersion(versions, 1), undefined);
  assert.equal(
    baselineVersion(
      [
        { id: 'a', number: 1, status: 'extracted' },
        { id: 'b', number: 2, status: 'extracted' },
      ],
      3,
    )?.id,
    'b',
  );
});

await test('carries matching quotes only and reports disjoint progress counts', () => {
  assert.equal(unchangedEvidence('Total: $5', 'Total: $5'), true);
  assert.equal(unchangedEvidence('Total: $5', 'Total: $6'), false);
  assert.equal(unchangedEvidence(null, null), false);
  assert.equal(unchangedEvidence('Total Due:      $5,230.29', 'Total Due: $5,230.29'), true);
  assert.equal(unchangedEvidence('twenty-four (24)\nmonths', 'twenty-four (24) months'), true);
  assert.equal(unchangedEvidence('Due Date: 2025-10-14', 'Due Date: 2025-11-13'), false);
  assert.deepEqual(
    reviewProgress([
      { review: { decision: 'CORRECTED', carriedFrom: 'old-review' } },
      { review: { decision: 'APPROVED', carriedFrom: null } },
      { review: null },
    ]),
    { carriedOver: 1, approved: 1, corrected: 0, pending: 1 },
  );
});
