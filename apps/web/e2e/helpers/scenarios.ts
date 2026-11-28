import { randomUUID } from 'node:crypto';

import { expect } from '@playwright/test';

import { api, baseURL, fieldOf, json, settled, type Accepted, type DocumentDetail } from './api';
import { sampleBytes, type Sample } from './fixtures';

// The browser's upload path: a direct upload to the bucket, then two racing finalize calls.
export async function signedUpload(
  sample: Sample,
  { origin, documentId }: { origin: string; documentId?: string },
) {
  const key = randomUUID();
  const createIntent = () =>
    api<{
      uploadId: string;
      url: string | null;
      method: string;
      headers: Record<string, string>;
    }>(
      '/api/upload-intents',
      json({ type: 'invoice', filename: sample, documentId }, { 'Idempotency-Key': key }),
      201,
    );
  const intent = await createIntent();
  if (!intent.url) {
    throw new Error('The upload intent did not return a transfer URL.');
  }
  const bytes = sampleBytes(sample);
  const preflight = await fetch(intent.url, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': intent.method,
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  expect(preflight.ok, await preflight.text()).toBe(true);
  expect([origin, '*']).toContain(preflight.headers.get('Access-Control-Allow-Origin'));
  const put = await fetch(intent.url, {
    method: intent.method,
    headers: { ...intent.headers, Origin: origin },
    body: new Uint8Array(bytes),
  });
  expect(put.ok, await put.text()).toBe(true);
  expect([origin, '*']).toContain(put.headers.get('Access-Control-Allow-Origin'));

  const path = documentId ? `/documents/${documentId}/versions` : '/documents';
  const [one, two] = await Promise.all([
    api<Accepted>(path, json({ uploadId: intent.uploadId }), 202),
    api<Accepted>(path, json({ uploadId: intent.uploadId }), 202),
  ]);
  expect(two.id).toBe(one.id);
  expect(two.currentVersion.id).toBe(one.currentVersion.id);
  expect('objectKey' in one).toBe(false);
  expect(await createIntent()).toEqual({ uploadId: intent.uploadId, url: null });

  // Replaying the signed URL afterwards must not change the accepted PDF.
  const replay = await fetch(intent.url, {
    method: intent.method,
    headers: intent.headers,
    body: '%PDF-test-replay',
  });
  expect(replay.ok, await replay.text()).toBe(true);
  const stored = await fetch(
    new URL(`/documents/${one.id}/pdf?version=${one.currentVersion.id}`, baseURL()),
  );
  expect(Buffer.from(await stored.arrayBuffer()).equals(bytes)).toBe(true);
  return one;
}

// The README walkthrough: review all five invoice fields, upload v2, and check what carried over.
export async function reviewAndRevise(origin: string) {
  const uploaded = await signedUpload('invoice-001.pdf', { origin });
  const opened = await api<DocumentDetail>(`/documents/${uploaded.id}`);
  expect(opened.id).toBe(uploaded.id);
  expect(['queued', 'extracting', 'extracted']).toContain(opened.status);

  const original = await settled(uploaded.id, 'extracted', 120);
  expect(original.values).toHaveLength(5);
  for (const field of original.values) {
    expect(field.value, `${field.field}: ${field.gapReason}`).not.toBeNull();
    await api(
      `/values/${field.id}/review`,
      json(
        field.field === 'vendor_name'
          ? {
              decision: 'correct',
              value: 'Meridian Office Supplies LLC',
              note: 'Verified supplier',
            }
          : { decision: 'approve' },
      ),
    );
  }

  await signedUpload('invoice-001.v2.pdf', { origin, documentId: uploaded.id });
  const revision = await settled(uploaded.id, 'extracted', 120);
  expect(revision.number).toBe(2);
  expect(revision.progress).toEqual({ pending: 2, approved: 0, corrected: 0, carriedOver: 3 });
  expect(fieldOf(revision, 'vendor_name').review?.note).toBe('Verified supplier');
  expect(
    revision.values
      .filter((field) => field.previous)
      .map((field) => field.field)
      .sort(),
  ).toEqual(['due_date', 'total_amount']);
  for (const [key, before, after] of [
    ['due_date', '2025-10-14', '2025-11-13'],
    ['total_amount', '5230.29', '6126.45'],
  ] as const) {
    const field = fieldOf(revision, key);
    expect(field.previous?.value).toBe(before);
    expect(field.previous?.versionNumber).toBe(1);
    expect(field.value).toBe(after);
  }

  // Version 1 stays readable but no longer accepts reviews.
  const history = await api<DocumentDetail>(`/documents/${uploaded.id}?version=${original.id}`);
  expect(history.selectedVersion.number).toBe(1);
  const superseded = await api<{ error: string }>(
    `/values/${original.values[0].id}/review`,
    json({ decision: 'correct', value: 'Edited history' }),
    409,
  );
  expect(superseded.error).toMatch(/superseded/);
  const unchanged = await api<DocumentDetail>(`/documents/${uploaded.id}?version=${original.id}`);
  expect(unchanged.selectedVersion.values[0].review).toEqual(
    history.selectedVersion.values[0].review,
  );
  const pdf = await fetch(
    new URL(`/documents/${uploaded.id}/pdf?version=${original.id}`, baseURL()),
  );
  expect(pdf.headers.get('Content-Type')).toBe('application/pdf');
  expect(
    Buffer.from(await pdf.arrayBuffer())
      .subarray(0, 5)
      .toString(),
  ).toBe('%PDF-');
}
