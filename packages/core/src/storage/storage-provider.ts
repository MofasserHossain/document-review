import { maxPdfBytes } from '../pdf-limits.ts';

import type { StorageAdapter } from './storage-adapter.ts';

const pdfContentType = 'application/pdf';
// A stalled bucket must fail the read rather than hold an extraction lease or a PDF request.
const readTimeoutMs = 30_000;

export class PdfTooLargeError extends Error {
  override name = 'PdfTooLargeError';

  constructor() {
    super('PDF exceeds 10 MiB.');
  }
}

// The app's storage rules: the PDF content type, the size limit, the read deadline and the prefix
// the orphan sweep lists. It reaches the bucket only through the adapter it is given.
export class StorageProvider {
  private readonly adapter: StorageAdapter;

  constructor(adapter: StorageAdapter) {
    this.adapter = adapter;
  }

  ensureBucket() {
    return this.adapter.ensureBucket();
  }

  signUpload(key: string, expiresInSeconds: number) {
    return this.adapter.signUpload(key, pdfContentType, expiresInSeconds);
  }

  async readPdf(key: string, signal?: AbortSignal) {
    const deadline = AbortSignal.timeout(readTimeoutMs);
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      for await (const chunk of this.adapter.read(
        key,
        signal ? AbortSignal.any([signal, deadline]) : deadline,
      )) {
        bytes += chunk.length;
        if (bytes > maxPdfBytes) {
          throw new PdfTooLargeError();
        }
        chunks.push(chunk);
      }
    } catch (error) {
      if (deadline.aborted) {
        throw new Error(`Storage did not return the PDF within ${readTimeoutMs / 1000} seconds.`, {
          cause: error,
        });
      }
      throw error;
    }
    return Buffer.concat(chunks, bytes);
  }

  savePdf(key: string, bytes: Uint8Array) {
    return this.adapter.write(key, bytes, pdfContentType);
  }

  deleteObject(key: string) {
    return this.adapter.delete(key);
  }

  // Version PDFs last written before the cutoff, one listing page of keys at a time.
  async *oldPdfObjectPages(before: Date) {
    for await (const objects of this.adapter.list('pdf/')) {
      const keys = objects.filter(({ updatedAt }) => updatedAt < before).map(({ key }) => key);
      if (keys.length) {
        yield keys;
      }
    }
  }
}
