import { api, baseURL, fieldOf, json, settled, upload, type DocumentDetail } from '../helpers/api';
import { sampleBytes } from '../helpers/fixtures';
import { reviewAndRevise } from '../helpers/scenarios';
import { mockMode } from '../helpers/stack';
import { expect, test } from '../helpers/test';

test.afterEach(() => {
  mockMode('normal');
});

test('carries unchanged reviews to v2 and keeps v1 read-only', async () => {
  await reviewAndRevise(baseURL());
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
