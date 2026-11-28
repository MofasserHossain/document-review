import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { z } from 'zod';

import {
  correctionValueSchema,
  documentListQuery,
  documentParams,
  fieldParams,
  reviewBody,
  revisionUpload,
  uploadFormSchema,
  uploadIntentBody,
  versionQuery,
} from './schemas.ts';

// Returns the parsed value, or the first error message a reviewer or API client would see.
function outcome(schema: z.ZodType, input: unknown) {
  const result = schema.safeParse(input);
  return result.success ? { value: result.data } : { error: result.error.issues[0]?.message };
}

await test('a money correction drops the currency symbol and grouping separators', () => {
  assert.deepEqual(outcome(correctionValueSchema('money'), '$1,985.00'), { value: '1985.00' });
  assert.deepEqual(outcome(correctionValueSchema('money'), 1985), { value: '1985' });
  assert.deepEqual(outcome(correctionValueSchema('money'), 'about two thousand'), {
    error: 'Enter an amount such as 1985.00.',
  });
});

await test('a date correction must be a real calendar date in YYYY-MM-DD', () => {
  assert.deepEqual(outcome(correctionValueSchema('date'), '2024-02-29'), { value: '2024-02-29' });
  for (const input of ['2025-02-30', '10/14/2025', '2025-10-14T00:00:00Z']) {
    assert.deepEqual(outcome(correctionValueSchema('date'), input), {
      error: 'Enter a real date as YYYY-MM-DD.',
    });
  }
});

await test('number and percent corrections become JSON numbers', () => {
  assert.deepEqual(outcome(correctionValueSchema('number'), ' 24 '), { value: 24 });
  assert.deepEqual(outcome(correctionValueSchema('number'), '24 months'), {
    error: 'Enter a number such as 24.',
  });
  assert.deepEqual(outcome(correctionValueSchema('number'), '9'.repeat(400)), {
    error: 'Enter a number such as 24.',
  });
  assert.deepEqual(outcome(correctionValueSchema('percent'), '4.2%'), { value: 4.2 });
  assert.deepEqual(outcome(correctionValueSchema('percent'), 4.2), { value: 4.2 });
  assert.deepEqual(outcome(correctionValueSchema('percent'), 'four'), {
    error: 'Enter a percentage such as 4.2.',
  });
});

await test('a text correction is trimmed and cannot be blank or longer than 2,000 characters', () => {
  assert.deepEqual(outcome(correctionValueSchema('string'), '  Meridian LLC '), {
    value: 'Meridian LLC',
  });
  assert.deepEqual(outcome(correctionValueSchema('string'), '   '), {
    error: 'Enter a corrected value.',
  });
  assert.deepEqual(outcome(correctionValueSchema('string'), 'x'.repeat(2001)), {
    error: 'Keep the value to 2,000 characters.',
  });
});

await test('a review is an approval or a correction that carries a value', () => {
  assert.deepEqual(outcome(reviewBody, { decision: 'approve' }), {
    value: { decision: 'approve', note: null },
  });
  assert.deepEqual(outcome(reviewBody, { decision: 'correct', value: '24', note: ' Checked ' }), {
    value: { decision: 'correct', value: '24', note: 'Checked' },
  });
  assert.deepEqual(outcome(reviewBody, { decision: 'maybe' }), {
    error: 'Choose approve or correct.',
  });
  assert.deepEqual(outcome(reviewBody, { decision: 'correct' }), {
    error: 'Enter a corrected value.',
  });
  assert.deepEqual(outcome(reviewBody, { decision: 'approve', note: 'x'.repeat(2001) }), {
    error: 'Keep the note to 2,000 characters.',
  });
});

await test('a new upload needs a document type, and a revision takes its document type', () => {
  assert.deepEqual(outcome(uploadIntentBody, { filename: 'a.pdf' }), {
    error: 'Select Invoice, Lease, or Market report.',
  });
  assert.deepEqual(outcome(uploadIntentBody, { type: 'invoice', filename: ' a.pdf ', size: 100 }), {
    value: { type: 'invoice', filename: 'a.pdf', size: 100 },
  });
  assert.deepEqual(
    outcome(uploadIntentBody, { documentId: 'doc-invoice-001', filename: 'v2.pdf' }),
    {
      value: { documentId: 'doc-invoice-001', filename: 'v2.pdf' },
    },
  );
  assert.deepEqual(outcome(uploadIntentBody, { type: 'invoice', filename: 'a.pdf', size: 1.5 }), {
    error: 'Provide a valid PDF file size.',
  });
  assert.deepEqual(outcome(uploadIntentBody, { type: 'invoice', filename: 'x'.repeat(256) }), {
    error: 'Provide a valid filename.',
  });
});

await test('route IDs are seeded document IDs or UUIDs', () => {
  const uuid = 'd073e73a-b056-478c-a2df-deae14a98ed0';
  assert.deepEqual(outcome(documentParams, { id: 'doc-invoice-001' }), {
    value: { id: 'doc-invoice-001' },
  });
  assert.deepEqual(outcome(documentParams, { id: uuid }), { value: { id: uuid } });
  assert.deepEqual(outcome(documentParams, { id: 'doc invoice' }), {
    error: 'Invalid document ID.',
  });
  assert.deepEqual(outcome(fieldParams, { id: 'not-a-field' }), { error: 'Invalid field ID.' });
  assert.deepEqual(outcome(versionQuery, {}), { value: {} });
  assert.deepEqual(outcome(versionQuery, { version: 'latest' }), {
    error: 'Invalid version ID.',
  });
});

await test('the upload form needs a PDF of at most 10 MiB', () => {
  const file = (size: number, name = 'scan.pdf', type = 'application/pdf') =>
    new File([new Uint8Array(size)], name, { type });
  assert.deepEqual(outcome(uploadFormSchema, { type: 'invoice' }), {
    error: 'Choose a PDF file.',
  });
  assert.deepEqual(
    outcome(uploadFormSchema, { type: 'invoice', file: file(10, 'notes.txt', 'text/plain') }),
    {
      error: 'Choose a PDF file.',
    },
  );
  assert.deepEqual(
    outcome(uploadFormSchema, { type: 'invoice', file: file(10 * 1024 * 1024 + 1) }),
    {
      error: 'Choose a PDF of up to 10 MiB.',
    },
  );
  assert.ok(
    'value' in outcome(uploadFormSchema, { type: 'lease', file: file(10, 'SCAN.PDF', '') }),
  );
});

await test('a revision upload checks a submitted type and then takes its document type', () => {
  const file = new File([new Uint8Array(10)], 'v2.pdf', { type: 'application/pdf' });
  assert.ok('value' in outcome(revisionUpload, { file }));
  assert.ok('value' in outcome(revisionUpload, { type: 'lease', file }));
  assert.deepEqual(outcome(revisionUpload, { type: 'unknown', file }), {
    error: 'Select Invoice, Lease, or Market report.',
  });
});

await test('document list limits default to 10 and accept integers up to 50', () => {
  assert.deepEqual(documentListQuery.parse({}), { limit: 10 });
  assert.equal(documentListQuery.parse({ limit: '50' }).limit, 50);
  for (const limit of ['0', '51', '1.5', 'abc', '']) {
    assert.equal(documentListQuery.safeParse({ limit }).success, false);
  }
});
