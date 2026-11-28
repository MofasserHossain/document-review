import { api, baseURL, fieldOf, json, settled, upload, type DocumentDetail } from '../helpers/api';
import { sampleBytes } from '../helpers/fixtures';
import { reviewAndRevise } from '../helpers/scenarios';
import { docker, mockMode } from '../helpers/stack';
import { expect, test } from '../helpers/test';

test.afterEach(() => {
  mockMode('normal');
});

test('carries unchanged reviews to v2 and keeps v1 read-only', async () => {
  await reviewAndRevise(baseURL());
});

test('rejects a review waiting behind the revision document lock', async () => {
  const invoice = await upload(sampleBytes('invoice-001.pdf'));
  const field = (await settled(invoice.id, 'extracted')).values[0];
  const result = docker(
    'exec',
    '-T',
    'worker',
    'node',
    '--input-type=module',
    '-e',
    `
    import assert from 'node:assert/strict';
    import { randomUUID } from 'node:crypto';
    import { setTimeout } from 'node:timers/promises';
    import { db } from '@review/core/db';
    const documentId = ${JSON.stringify(invoice.id)};
    const fieldId = ${JSON.stringify(field.id)};
    let review;
    try {
      await db.$transaction(async (tx) => {
        await tx.$queryRaw\`SELECT id FROM "Document" WHERE id = \${documentId} FOR UPDATE\`;
        const [{ pid }] = await tx.$queryRaw\`SELECT pg_backend_pid() AS pid\`;
        review = fetch('http://web:3000/values/' + fieldId + '/review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision: 'approve' }),
          signal: AbortSignal.timeout(10000),
        });
        const deadline = Date.now() + 5000;
        for (;;) {
          const [activity] = await db.$queryRaw\`
            SELECT EXISTS (
              SELECT 1 FROM pg_stat_activity
              WHERE wait_event_type = 'Lock' AND \${pid} = ANY(pg_blocking_pids(pid))
            ) AS blocked
          \`;
          if (activity.blocked) break;
          assert.ok(Date.now() < deadline, 'review never waited for the document lock');
          await setTimeout(50);
        }
        await tx.documentVersion.create({
          data: { documentId, number: 2, filename: 'revision.pdf', objectKey: 'test/' + randomUUID(), status: 'FAILED' },
        });
      }, { timeout: 8000 });
      const response = await review;
      assert.equal(response.status, 409);
      assert.equal(await db.fieldReview.count({ where: { fieldValueId: fieldId } }), 0);
      console.log('Review lock verified');
    } finally {
      await db.$disconnect();
    }
  `,
  );
  expect(result).toContain('Review lock verified');
});

test('carries reviews from the last extracted version past a failed revision', async () => {
  const document = await upload(sampleBytes('invoice-001.pdf'));
  for (const field of (await settled(document.id, 'extracted')).values) {
    await api(
      `/values/${field.id}/review`,
      json(
        field.field === 'vendor_name'
          ? { decision: 'correct', value: 'Meridian Office Supplies LLC' }
          : { decision: 'approve' },
      ),
    );
  }
  mockMode('error');
  await upload(sampleBytes('invoice-001.v2.pdf'), { path: `/documents/${document.id}/versions` });
  await settled(document.id, 'failed', 90);
  mockMode('normal');
  await upload(sampleBytes('invoice-001.v2.pdf'), { path: `/documents/${document.id}/versions` });

  const third = await settled(document.id, 'extracted');
  expect(third.number).toBe(3);
  expect(third.progress).toEqual({ pending: 2, approved: 0, corrected: 0, carriedOver: 3 });
  expect(
    third.values
      .filter((field) => field.previous)
      .sort((a, b) => a.field.localeCompare(b.field))
      .map((field) => [field.field, field.previous?.versionNumber]),
  ).toEqual([
    ['due_date', 1],
    ['total_amount', 1],
  ]);
});

test('carries unchanged reviews when the model quotes them differently in the revision', async () => {
  const document = await upload(sampleBytes('invoice-001.pdf'));
  for (const field of (await settled(document.id, 'extracted')).values) {
    await api(`/values/${field.id}/review`, json({ decision: 'approve' }));
  }
  mockMode('reworded-quotes');
  await upload(sampleBytes('invoice-001.v2.pdf'), { path: `/documents/${document.id}/versions` });

  const revision = await settled(document.id, 'extracted');
  // The quotes differ from version 1, but the text behind them is the same in both versions.
  expect(fieldOf(revision, 'invoice_number').evidence).toBe('INV-2025-0847');
  expect(fieldOf(revision, 'vendor_name').evidence).toContain('482 Commerce Way');
  expect(revision.progress).toEqual({ pending: 2, approved: 0, corrected: 0, carriedOver: 3 });
  expect(
    revision.values
      .filter((field) => field.previous)
      .map((field) => field.field)
      .sort(),
  ).toEqual(['due_date', 'total_amount']);
});

test('rejects a revision while the current version is extracting', async () => {
  mockMode('slow');
  const busy = await upload(sampleBytes('invoice-001.pdf'));
  await settled(busy.id, 'extracting');
  await upload(sampleBytes('invoice-001.v2.pdf'), {
    path: `/documents/${busy.id}/versions`,
    status: 409,
  });
  await settled(busy.id, 'extracted');
});

// A gap has no quote to compare, so even a corrected gap returns to pending in the next version.
test('keeps a reviewed gap pending in the next version and shows its earlier review', async () => {
  const report = await upload(sampleBytes('market-report-excerpt-001.pdf'), {
    type: 'market_report',
  });
  for (const field of (await settled(report.id, 'extracted')).values) {
    await api(
      `/values/${field.id}/review`,
      json(
        field.value === null ? { decision: 'correct', value: '61250' } : { decision: 'approve' },
      ),
    );
  }
  await upload(sampleBytes('market-report-excerpt-001.pdf'), {
    path: `/documents/${report.id}/versions`,
    type: 'market_report',
  });
  const revised = await settled(report.id, 'extracted');
  expect(revised.progress).toEqual({ pending: 1, approved: 0, corrected: 0, carriedOver: 5 });
  const income = fieldOf(revised, 'median_household_income');
  expect(income.review).toBeNull();
  expect(income.previous?.review?.reviewedValue).toBe('61250');
});

test('accepts one of two simultaneous revisions and rejects the other with 409', async () => {
  const invoice = await upload(sampleBytes('invoice-001.pdf'));
  await settled(invoice.id, 'extracted');
  const revise = () => {
    const body = new FormData();
    const pdf = new Blob([new Uint8Array(sampleBytes('invoice-001.v2.pdf'))], {
      type: 'application/pdf',
    });
    body.set('file', pdf, 'invoice-001.v2.pdf');
    return fetch(new URL(`/documents/${invoice.id}/versions`, baseURL()), {
      method: 'POST',
      body,
    });
  };
  const statuses = (await Promise.all([revise(), revise()])).map((response) => response.status);
  expect(statuses.sort((a, b) => a - b)).toEqual([202, 409]);
  const detail = await api<DocumentDetail>(`/documents/${invoice.id}`);
  expect(detail.versions.map((version) => version.number)).toEqual([2, 1]);
  await settled(invoice.id, 'extracted');
});
