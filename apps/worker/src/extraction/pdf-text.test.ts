import assert from 'node:assert/strict';
import { test } from 'node:test';

import { maxExtractionTextBytes, validateParsedPdfText } from './pdf-text.ts';

await test('rejects empty and oversized PDF text without changing buffered evidence', () => {
  assert.throws(() => validateParsedPdfText('\n\f'), /no readable text/);
  assert.throws(() => validateParsedPdfText('é'.repeat(maxExtractionTextBytes / 2 + 1)), /1 MiB/);
  assert.equal(
    validateParsedPdfText('  First page\n\f  Second page\n'),
    '  First page\n\f  Second page\n',
  );
});

await test('accepts exactly 50 pages and rejects the next page', () => {
  const allowed = 'Page text\n\f'.repeat(50);
  assert.equal(validateParsedPdfText(allowed), allowed);
  assert.throws(
    () => validateParsedPdfText(allowed + 'Extra page\n\f'),
    /50-page extraction limit/,
  );
});
