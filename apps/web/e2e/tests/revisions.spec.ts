import { api, baseURL, json, settled, upload } from '../helpers/api';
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
