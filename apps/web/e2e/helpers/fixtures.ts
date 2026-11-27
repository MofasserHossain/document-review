import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export type Sample =
  | 'invoice-001.pdf'
  | 'invoice-001.v2.pdf'
  | 'lease-excerpt-001.pdf'
  | 'market-report-excerpt-001.pdf';

export function samplePath(sample: Sample) {
  return resolve(__dirname, '../../../../fixtures/documents', sample);
}

export function sampleBytes(sample: Sample) {
  return readFileSync(samplePath(sample));
}
