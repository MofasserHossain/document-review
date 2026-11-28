import { randomUUID } from 'node:crypto';

import {
  api,
  baseURL,
  json,
  settled,
  upload,
  waitFor,
  type DocumentDetail,
  type UploadRecord,
} from '../helpers/api';
import { sampleBytes } from '../helpers/fixtures';
import { signedUpload } from '../helpers/scenarios';
import { docker, sql } from '../helpers/stack';
import { expect, test } from '../helpers/test';

test('a signed upload is accepted once, snapshotted and safe to replay', async () => {
  // The bucket allows a second local origin, so the browser can use either host name.
  const origin = `http://lune.localhost:${new URL(baseURL()).port}`;
  const accepted = await signedUpload('invoice-001.pdf', { origin });
  const opened = await api<DocumentDetail>(`/documents/${accepted.id}`);
  expect(opened.currentVersion.id).toBe(accepted.currentVersion.id);
});

test('a multipart upload returns the document it created', async () => {
  const accepted = await upload(sampleBytes('invoice-001.pdf'), {
    filename: 'invoice-multipart.pdf',
  });
  expect(accepted.status).toBe('queued');
  const opened = await api<DocumentDetail>(`/documents/${accepted.id}`);
  expect(opened.currentVersion.id).toBe(accepted.currentVersion.id);
});

test('replays multipart submissions without duplicating documents or revisions', async () => {
  const bytes = sampleBytes('invoice-001.pdf');
  const idempotencyKey = randomUUID();
  const [first, replay] = await Promise.all([
    upload(bytes, { idempotencyKey }),
    upload(bytes, { idempotencyKey }),
  ]);
  expect(replay.id).toBe(first.id);
  expect(replay.currentVersion.id).toBe(first.currentVersion.id);
  await upload(bytes, { idempotencyKey, filename: 'different.pdf', status: 409 });
  await settled(first.id, 'extracted');

  const options = {
    path: `/documents/${first.id}/versions`,
    idempotencyKey: randomUUID(),
  };
  const revision = await upload(sampleBytes('invoice-001.v2.pdf'), options);
  await settled(first.id, 'extracted');
  const repeated = await upload(sampleBytes('invoice-001.v2.pdf'), options);
  expect(repeated.currentVersion.id).toBe(revision.currentVersion.id);
  const detail = await api<DocumentDetail>(`/documents/${first.id}`);
  expect(detail.versions.map(({ number }) => number)).toEqual([2, 1]);
});

test('sweeps unreferenced PDFs while retaining version PDFs', async () => {
  const key = `pdf/${randomUUID()}.pdf`;
  const stored = await upload(sampleBytes('invoice-001.pdf'));
  const objectKey = sql(
    `SELECT "objectKey" FROM "DocumentVersion" WHERE id = '${stored.currentVersion.id}'`,
  );
  const result = docker(
    'exec',
    '-T',
    'worker',
    'node',
    '--input-type=module',
    '-e',
    `
    import assert from 'node:assert/strict';
    import { db } from '@review/core/db';
    import { getStorage } from '@review/core/storage';
    import { removeOrphanedPdfs } from './src/upload-maintenance.ts';
    const storage = getStorage();
    const orphan = ${JSON.stringify(key)};
    const retained = ${JSON.stringify(objectKey)};
    try {
      await storage.savePdf(orphan, Buffer.from('%PDF-orphan'));
      await removeOrphanedPdfs(new Date(0));
      await storage.readPdf(orphan);
      await removeOrphanedPdfs(new Date(Date.now() + 60000));
      await assert.rejects(storage.readPdf(orphan), { name: 'StorageObjectNotFoundError' });
      await storage.readPdf(retained);
      console.log('PDF cleanup verified');
    } finally {
      await db.$disconnect();
    }
  `,
  );
  expect(result).toContain('PDF cleanup verified');
});

test('rejects oversized, untyped and non-PDF uploads', async () => {
  const oversized = await api<{ error: string }>(
    '/api/upload-intents',
    json({ type: 'invoice', filename: 'large.pdf', size: 10 * 1024 * 1024 + 1 }),
    413,
  );
  expect(oversized.error).toMatch(/10 MiB/);
  await upload(sampleBytes('invoice-001.pdf'), { type: 'unknown', status: 400 });
  await upload(Buffer.from('invalid bytes'), { status: 422 });
});

test('tracks failed, reported, expired and dismissed uploads without creating versions', async () => {
  await upload(Buffer.from('invalid bytes'), { filename: 'not-a-pdf.pdf', status: 422 });
  const early = await api<{ uploadId: string }>(
    '/api/upload-intents',
    json({ type: 'invoice', filename: 'early.pdf', size: 100 }),
    201,
  );
  const premature = await api<{ error: string }>(
    '/documents',
    json({ uploadId: early.uploadId }),
    409,
  );
  expect(premature.error).toMatch(/Upload the PDF/);

  const reported = await api<{ uploadId: string }>(
    '/api/upload-intents',
    json({ type: 'invoice', filename: 'reported.pdf' }),
    201,
  );
  await api(
    `/api/upload-intents/${reported.uploadId}/failure`,
    json({ reason: 'Network error during transfer.' }),
  );
  await api('/documents', json({ uploadId: reported.uploadId }), 410);

  const expiring = await api<{ uploadId: string }>(
    '/api/upload-intents',
    json({ type: 'invoice', filename: 'expiring.pdf' }),
    201,
  );
  sql(
    `UPDATE "UploadDocument" SET "expiresAt" = now() - interval '1 minute' WHERE id = '${expiring.uploadId}'`,
  );
  const uploads = await waitFor('the worker to fail the expired upload', async () => {
    const listed = await api<UploadRecord[]>('/api/upload-intents');
    return listed.some((item) => item.id === expiring.uploadId && item.status === 'failed')
      ? listed
      : false;
  });
  const failure = (id: string) => uploads.find((item) => item.id === id)?.failure;
  expect(failure(early.uploadId)).toMatch(/Upload the PDF/);
  expect(failure(reported.uploadId)).toBe('Network error during transfer.');
  expect(failure(expiring.uploadId)).toMatch(/expired/);
  expect(uploads.find((item) => item.filename === 'not-a-pdf.pdf')?.failure).toBe(
    'The file has no PDF header.',
  );
  expect(
    sql(
      `SELECT count(*) FROM "DocumentVersion" WHERE "uploadIntentId" IN ('${early.uploadId}', '${reported.uploadId}', '${expiring.uploadId}')`,
    ),
  ).toBe('0');

  // A rejected revision leaves the document's current version alone.
  const before = await api<DocumentDetail>('/documents/doc-lease-001');
  await upload(Buffer.from('not a pdf'), {
    path: '/documents/doc-lease-001/versions',
    status: 422,
  });
  const after = await api<DocumentDetail>('/documents/doc-lease-001');
  expect(after.currentVersion.id).toBe(before.currentVersion.id);
  expect(after.versions).toHaveLength(before.versions.length);
  const [revisionUpload] = await api<UploadRecord[]>(
    '/api/upload-intents?documentId=doc-lease-001',
  );
  expect(revisionUpload.status).toBe('failed');
  expect(revisionUpload.failure).toMatch(/PDF header/);

  await api(`/api/upload-intents/${reported.uploadId}/dismiss`, json({}));
  const remaining = await api<UploadRecord[]>('/api/upload-intents');
  expect(remaining.map((item) => item.id)).not.toContain(reported.uploadId);
});
