import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildExtractionPrompt } from './prompt.ts';

await test('passes the original text through the JSON request without losing line breaks or spacing', () => {
  const documentText = 'Invoice\r\nTotal Due:   $2.00\n"Vendor"';
  const result = buildExtractionPrompt({
    documentType: 'invoice',
    documentText,
    expectedFields: [{ field: 'total_amount', type: 'money' }],
  });
  const body = JSON.parse(result.messages[1].content);
  assert.equal(body.documentText, documentText);
  assert.match(body.requestedFields[0].guidance, /Total Due/);
});

await test('keeps all pages in order and preserves a page-break quote verbatim', () => {
  const documentText = 'Page subtotal: $500.00\n\fTotal Due: $565.00\n\f';
  const { messages } = buildExtractionPrompt({
    documentType: 'invoice',
    expectedFields: [{ field: 'total_amount', type: 'money' }],
    documentText,
  });
  const request = JSON.parse(messages[1].content);
  assert.equal(request.pageCount, 2);
  assert.equal(request.documentText, documentText);
  assert.match(messages[0].content, /Read the entire document/);
});
