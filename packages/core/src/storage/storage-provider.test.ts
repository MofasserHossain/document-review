import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  StorageObjectNotFoundError,
  type SignedUpload,
  type StorageAdapter,
  type StoredObject,
} from './storage-adapter.ts';
import { PdfTooLargeError, StorageProvider } from './storage-provider.ts';

const MiB = 1024 * 1024;

// A second adapter with no SDK: StorageProvider depends only on the StorageAdapter interface.
class MemoryAdapter implements StorageAdapter {
  readonly objects = new Map<string, { bytes: Uint8Array; contentType: string; updatedAt: Date }>();
  readonly signed: { key: string; contentType: string; expiresInSeconds: number }[] = [];
  openReads = 0;
  chunksRead = 0;

  ensureBucket() {
    return Promise.resolve();
  }

  signUpload(key: string, contentType: string, expiresInSeconds: number): Promise<SignedUpload> {
    this.signed.push({ key, contentType, expiresInSeconds });
    return Promise.resolve({
      url: `memory://${key}`,
      method: 'PUT',
      headers: { 'Content-Type': contentType },
    });
  }

  // Yields 1 MiB chunks so the provider's size limit applies mid-stream.
  async *read(key: string) {
    const object = this.objects.get(key);
    if (!object) {
      throw new StorageObjectNotFoundError(key);
    }
    this.openReads += 1;
    try {
      for (let offset = 0; offset < object.bytes.length; offset += MiB) {
        this.chunksRead += 1;
        yield object.bytes.subarray(offset, offset + MiB);
        await Promise.resolve();
      }
    } finally {
      this.openReads -= 1;
    }
  }

  write(key: string, bytes: Uint8Array, contentType: string) {
    this.objects.set(key, { bytes, contentType, updatedAt: new Date() });
    return Promise.resolve();
  }

  delete(key: string) {
    this.objects.delete(key);
    return Promise.resolve();
  }

  // One object per page, to show that the provider reads every page.
  async *list(prefix: string) {
    for (const [key, { updatedAt }] of this.objects) {
      if (key.startsWith(prefix)) {
        await Promise.resolve();
        yield [{ key, updatedAt }] satisfies StoredObject[];
      }
    }
  }
}

await test('saves a PDF with its content type and reads it back across chunks', async () => {
  const adapter = new MemoryAdapter();
  const storage = new StorageProvider(adapter);
  const bytes = new Uint8Array(2 * MiB + 3).fill(7);

  await storage.savePdf('pdf/a.pdf', bytes);

  assert.equal(adapter.objects.get('pdf/a.pdf')?.contentType, 'application/pdf');
  const read = await storage.readPdf('pdf/a.pdf');
  assert.equal(read.length, 2 * MiB + 3);
  assert.ok(read.equals(Buffer.from(bytes)));
  assert.equal(adapter.chunksRead, 3);
});

await test('stops reading a PDF once it passes 10 MiB', async () => {
  const adapter = new MemoryAdapter();
  const storage = new StorageProvider(adapter);
  await storage.savePdf('pdf/large.pdf', new Uint8Array(20 * MiB));

  await assert.rejects(storage.readPdf('pdf/large.pdf'), (error) => {
    assert.ok(error instanceof PdfTooLargeError);
    assert.equal(error.message, 'PDF exceeds 10 MiB.');
    return true;
  });
  assert.equal(adapter.chunksRead, 11);
  assert.equal(adapter.openReads, 0);
});

await test('passes on the missing-object error without the key in its message', async () => {
  const storage = new StorageProvider(new MemoryAdapter());

  // A worker failure message reaches reviewers, and object keys stay on the server.
  await assert.rejects(storage.readPdf('pdf/missing.pdf'), (error) => {
    assert.ok(error instanceof StorageObjectNotFoundError);
    assert.equal(error.message, 'The PDF is missing from storage.');
    assert.equal(error.key, 'pdf/missing.pdf');
    return true;
  });
});

await test('signs an upload as a PDF for the given lifetime', async () => {
  const adapter = new MemoryAdapter();
  const storage = new StorageProvider(adapter);

  const upload = await storage.signUpload('staging/abc', 120);

  assert.deepEqual(adapter.signed, [
    { key: 'staging/abc', contentType: 'application/pdf', expiresInSeconds: 120 },
  ]);
  assert.deepEqual(upload, {
    url: 'memory://staging/abc',
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf' },
  });
});

await test('lists only version PDFs written before the cutoff, from every page', async () => {
  const adapter = new MemoryAdapter();
  const storage = new StorageProvider(adapter);
  const old = new Date('2026-01-01T00:00:00Z');
  const recent = new Date('2026-06-01T00:00:00Z');
  for (const [key, updatedAt] of [
    ['pdf/old-1.pdf', old],
    ['pdf/recent.pdf', recent],
    ['staging/old', old],
    ['fixtures/doc-invoice-001/1.pdf', old],
    ['pdf/old-2.pdf', old],
  ] as const) {
    adapter.objects.set(key, {
      bytes: new Uint8Array(1),
      contentType: 'application/pdf',
      updatedAt,
    });
  }

  const pages = [];
  for await (const keys of storage.oldPdfObjectPages(new Date('2026-03-01T00:00:00Z'))) {
    pages.push(keys);
  }

  assert.deepEqual(pages, [['pdf/old-1.pdf'], ['pdf/old-2.pdf']]);
});
