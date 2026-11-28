import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import {
  isPdfOutputLimit,
  maxExtractionTextBytes,
  pdfParseTimeoutMs,
  validateParsedPdfText,
} from './pdf-text.ts';

const exec = promisify(execFile);

function abortReason(signal: AbortSignal) {
  return signal.reason instanceof Error ? signal.reason : new Error('Extraction was stopped.');
}

export async function parsePdf(bytes: Buffer, signal: AbortSignal) {
  const dir = await mkdtemp(join(tmpdir(), 'review-pdf-'));
  try {
    const path = join(dir, 'source.pdf');
    await writeFile(path, bytes);
    const { stdout } = await exec('pdftotext', ['-layout', path, '-'], {
      timeout: pdfParseTimeoutMs,
      maxBuffer: maxExtractionTextBytes,
      signal,
    });
    return validateParsedPdfText(stdout);
  } catch (error) {
    if (signal.aborted) {
      throw abortReason(signal);
    }
    if (isPdfOutputLimit(error)) {
      throw new Error('The PDF text exceeds the 1 MiB extraction limit.');
    }
    if (error instanceof Error && 'killed' in error && error.killed === true) {
      throw new Error('PDF parsing exceeded 15 seconds.');
    }
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
