import { api, fieldOf, settled, upload } from '../helpers/api';
import { sampleBytes } from '../helpers/fixtures';
import { joinedPdf, mockMode } from '../helpers/stack';
import { expect, test } from '../helpers/test';

test.afterEach(() => {
  mockMode('normal');
});

test('reads invoice evidence from the second page of a merged PDF', async () => {
  const merged = await upload(joinedPdf(['lease-excerpt-001.pdf', 'invoice-001.pdf']));
  const version = await settled(merged.id, 'extracted');
  expect(fieldOf(version, 'total_amount').value).toBe('5230.29');
});

test('fails a PDF beyond the page limit with a visible reason', async () => {
  const pages = Array.from({ length: 51 }, () => 'invoice-001.pdf');
  const long = await upload(joinedPdf(pages));
  expect((await settled(long.id, 'failed')).failure).toMatch(/50-page extraction limit/);
});

test('fails an unparseable PDF visibly', async () => {
  const corrupt = await upload(Buffer.from('%PDF-unparseable'));
  expect((await settled(corrupt.id, 'failed')).failure).toBeTruthy();
});

test('stores a quote the model invented as a gap', async () => {
  mockMode('invented-quote');
  const invented = await upload(sampleBytes('invoice-001.pdf'));
  const dueDate = fieldOf(await settled(invented.id, 'extracted'), 'due_date');
  expect(dueDate.value).toBeNull();
  expect(dueDate.gapReason).toMatch(/verbatim/);
});

test('shows a provider failure and retries the same version', async () => {
  mockMode('error');
  const failing = await upload(sampleBytes('invoice-001.pdf'));
  // The worker retries provider errors with backoff before it records the failure.
  const failed = await settled(failing.id, 'failed', 90);
  expect(failed.failure).toBeTruthy();
  mockMode('normal');
  await api(`/documents/${failing.id}/retry`, { method: 'POST' }, 202);
  const retried = await settled(failing.id, 'extracted');
  expect(retried.id).toBe(failed.id);
  expect(retried.values).toHaveLength(5);
});
