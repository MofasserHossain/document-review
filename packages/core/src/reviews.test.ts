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

// Lines of the parsed text of fixtures/documents/invoice-001.pdf and its revision.
const invoiceV1 = [
  'MERIDIAN OFFICE SUPPLIES LLC',
  '482 Commerce Way, Suite 210',
  'Eastport, CA 94702',
  '',
  'INVOICE',
  '',
  'Invoice Number: INV-2025-0847',
  'Issue Date: 2025-09-14',
  'Due Date: 2025-10-14',
  '                                              Total Due:      $5,230.29',
].join('\n');
const invoiceV2 = [
  'MERIDIAN OFFICE SUPPLIES LLC',
  '482 Commerce Way, Suite 210',
  'Eastport, CA 94702',
  '',
  'INVOICE (REVISED)',
  '',
  'Invoice Number: INV-2025-0847',
  'Issue Date: 2025-09-14',
  'Due Date: 2025-11-13',
  '                                              Total Due:      $6,126.45',
  'This revised invoice supersedes the version issued on 2025-09-14 and',
].join('\n');
const inV1 = (value: unknown, evidence: string | null) => ({ value, evidence, text: invoiceV1 });
const inV2 = (value: unknown, evidence: string | null) => ({ value, evidence, text: invoiceV2 });

await test('carries a review when the model quotes an unchanged field differently', () => {
  // A live model quoted the vendor alone in version 1 and with its address in version 2.
  assert.equal(
    unchangedEvidence(
      inV1('MERIDIAN OFFICE SUPPLIES LLC', 'MERIDIAN OFFICE SUPPLIES LLC'),
      inV2(
        'Meridian Office Supplies LLC',
        'MERIDIAN OFFICE SUPPLIES LLC\n482 Commerce Way, Suite 210\nEastport, CA 94702',
      ),
    ),
    true,
  );
  assert.equal(
    unchangedEvidence(
      inV1('INV-2025-0847', 'Invoice Number: INV-2025-0847'),
      inV2('INV-2025-0847', 'INV-2025-0847'),
    ),
    true,
  );
  assert.equal(
    unchangedEvidence(inV1('5230.29', 'Total Due: $5,230.29'), {
      value: '5230.290',
      evidence: 'Total Due:      $5,230.29',
      text: null,
    }),
    true,
  );
  assert.equal(
    unchangedEvidence(
      { value: 24, evidence: 'twenty-four (24)\nmonths', text: null },
      { value: 24, evidence: 'twenty-four (24) months', text: null },
    ),
    true,
  );
});

await test('sends a field back to review when its value or the text behind it changed', () => {
  assert.equal(
    unchangedEvidence(
      inV1('2025-10-14', 'Due Date: 2025-10-14'),
      inV2('2025-11-13', 'Due Date: 2025-11-13'),
    ),
    false,
  );
  assert.equal(
    unchangedEvidence(
      inV1('5230.29', 'Total Due:      $5,230.29'),
      inV2('6126.45', 'Total Due:      $6,126.45'),
    ),
    false,
  );
  // An identical quote doesn't carry an approval onto a value nobody reviewed.
  assert.equal(
    unchangedEvidence(
      inV1('2025-09-14', 'Issue Date: 2025-09-14'),
      inV2('2025-09-15', 'Issue Date: 2025-09-14'),
    ),
    false,
  );
  // A quote from text that is new in the revision is new evidence, even for the same value.
  assert.equal(
    unchangedEvidence(
      inV1('2025-09-14', 'Issue Date: 2025-09-14'),
      inV2('2025-09-14', 'supersedes the version issued on 2025-09-14'),
    ),
    false,
  );
  assert.equal(unchangedEvidence(inV1(null, null), inV2(null, null)), false);
  assert.equal(unchangedEvidence(undefined, inV2('INV-2025-0847', 'INV-2025-0847')), false);
});

await test('counts each field once in review progress', () => {
  assert.deepEqual(
    reviewProgress([
      { review: { decision: 'CORRECTED', carriedFrom: 'old-review' } },
      { review: { decision: 'APPROVED', carriedFrom: null } },
      { review: null },
    ]),
    { carriedOver: 1, approved: 1, corrected: 0, pending: 1 },
  );
});
