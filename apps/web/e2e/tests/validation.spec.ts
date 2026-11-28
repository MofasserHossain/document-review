import { randomUUID } from 'node:crypto';

import { api, fieldOf, json, settled, upload, type Version } from '../helpers/api';
import { sampleBytes } from '../helpers/fixtures';
import { expect, test } from '../helpers/test';

type Rejection = { error: string; issues?: { path: string; message: string }[] };
type Reviewed = { decision: string; reviewedValue: string | number | null };

test('rejects malformed IDs, queries and bodies with 400 and the failing fields', async () => {
  expect(
    await api<Rejection>('/values/not-a-field/review', json({ decision: 'approve' }), 400),
  ).toEqual({ error: 'Invalid field ID.', issues: [{ path: 'id', message: 'Invalid field ID.' }] });
  expect(
    (await api<Rejection>('/documents/doc-invoice-001?version=latest', undefined, 400)).issues,
  ).toEqual([{ path: 'version', message: 'Invalid version ID.' }]);
  await api('/documents/doc-invoice-001/pdf?version=latest', undefined, 400);
  await api('/documents/doc%20invoice/progress', undefined, 400);
  await api('/api/upload-intents?documentId=doc%20invoice', undefined, 400);
  await api('/api/upload-intents/not-an-upload/dismiss', json({}), 400);

  expect(
    (await api<Rejection>('/api/upload-intents', json({ filename: 'untyped.pdf' }), 400)).issues,
  ).toEqual([{ path: 'type', message: 'Select Invoice, Lease, or Market report.' }]);
  const sized = await api<Rejection>(
    '/api/upload-intents',
    json({ type: 'invoice', filename: 'sized.pdf', size: -1 }),
    400,
  );
  expect(sized.issues?.map((issue) => issue.path)).toEqual(['size']);

  const field = `/values/${randomUUID()}/review`;
  expect((await api<Rejection>(field, json({ decision: 'maybe' }), 400)).error).toBe(
    'Choose approve or correct.',
  );
  const garbled = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' };
  expect((await api<Rejection>(field, garbled, 400)).error).toBe('Invalid request body.');
});

test('limits the document list and paginates in both directions', async () => {
  type Page = { documents: { id: string }[]; nextCursor: string | null; prevCursor: string | null };
  const { documents } = await api<Page>('/documents?limit=3');
  expect(documents).toHaveLength(3);
  const first = await api<Page>('/documents?limit=1');
  expect(first.documents).toEqual([documents[0]]);
  expect(first.prevCursor).toBeNull();

  const second = await api<Page>(`/documents?limit=1&lowerCursor=${first.nextCursor}`);
  expect(second.documents).toEqual([documents[1]]);
  const third = await api<Page>(`/documents?limit=1&lowerCursor=${second.nextCursor}`);
  expect(third.documents).toEqual([documents[2]]);

  const back = await api<Page>(`/documents?limit=1&upperCursor=${third.prevCursor}`);
  expect(back).toEqual(second);
  const previousTwo = await api<Page>(`/documents?limit=2&upperCursor=${third.prevCursor}`);
  expect(previousTwo.documents).toEqual(documents.slice(0, 2));
  expect(previousTwo.prevCursor).toBeNull();
  expect(previousTwo.nextCursor).toBe(documents[1].id);
  expect(await api<Page>(`/documents?limit=1&upperCursor=${back.prevCursor}`)).toEqual(first);
  expect(await api<Page>(`/documents?limit=1&cursor=${first.nextCursor}`)).toEqual(second);

  const invalid = await api<Rejection>('/documents?limit=51', undefined, 400);
  expect(invalid.issues?.map(({ path }) => path)).toEqual(['limit']);
  await api('/documents?lowerCursor=first&upperCursor=second', undefined, 400);
});

test('checks a correction against its field type and stores it in that type', async () => {
  const correct = (version: Version, field: string, value: unknown, status = 200) =>
    api<Reviewed & Rejection>(
      `/values/${fieldOf(version, field).id}/review`,
      json({ decision: 'correct', value }),
      status,
    );

  const invoice = await settled((await upload(sampleBytes('invoice-001.pdf'))).id, 'extracted');
  expect(Object.fromEntries(invoice.values.map(({ field, type }) => [field, type]))).toEqual({
    invoice_number: 'string',
    issue_date: 'date',
    due_date: 'date',
    vendor_name: 'string',
    total_amount: 'money',
  });
  expect((await correct(invoice, 'total_amount', 'about two thousand', 400)).error).toBe(
    'Enter an amount such as 1985.00.',
  );
  expect((await correct(invoice, 'total_amount', '$1,985.00')).reviewedValue).toBe('1985.00');
  expect((await correct(invoice, 'issue_date', '2025-02-30', 400)).error).toBe(
    'Enter a real date as YYYY-MM-DD.',
  );
  expect((await correct(invoice, 'issue_date', '2025-10-14')).reviewedValue).toBe('2025-10-14');
  expect((await correct(invoice, 'vendor_name', '   ', 400)).error).toBe(
    'Enter a corrected value.',
  );
  expect((await correct(invoice, 'vendor_name', ' Meridian LLC ')).reviewedValue).toBe(
    'Meridian LLC',
  );

  const lease = await upload(sampleBytes('lease-excerpt-001.pdf'), { type: 'lease' });
  const leaseVersion = await settled(lease.id, 'extracted');
  expect((await correct(leaseVersion, 'term_months', '24 months', 400)).error).toBe(
    'Enter a number such as 24.',
  );
  expect((await correct(leaseVersion, 'term_months', '24')).reviewedValue).toBe(24);

  const report = await upload(sampleBytes('market-report-excerpt-001.pdf'), {
    type: 'market_report',
  });
  const reportVersion = await settled(report.id, 'extracted');
  expect((await correct(reportVersion, 'vacancy_rate', '4.2%')).reviewedValue).toBe(4.2);
});
