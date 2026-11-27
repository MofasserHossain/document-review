import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildExtractionPrompt } from './prompt.ts';

function requestParts(content: string) {
  const [header] = content.split('\n', 1);
  return { header: JSON.parse(header), body: content.slice(header.length + 1) };
}

await test('sends the document text unescaped so the model can copy quotes exactly', () => {
  const documentText =
    'Harborview\nResidential LP ("Landlord") and Dana Okafor ("Tenant").\r\n  C:\\path';
  const { messages } = buildExtractionPrompt({
    documentType: 'lease',
    documentText,
    expectedFields: [{ field: 'tenant_name', type: 'string' }],
  });
  const { header, body } = requestParts(messages[1].content);
  assert.equal(body, `<document_text>\n${documentText}\n</document_text>`);
  assert.equal(header.documentType, 'lease');
  assert.equal(header.requestedFields[0].field, 'tenant_name');
  assert.match(header.requestedFields[0].guidance, /tenant role/);
});

await test('keeps all pages in order and preserves a page-break quote verbatim', () => {
  const documentText = 'Page subtotal: $500.00\n\fTotal Due: $565.00\n\f';
  const { messages } = buildExtractionPrompt({
    documentType: 'invoice',
    expectedFields: [{ field: 'total_amount', type: 'money' }],
    documentText,
  });
  const { header, body } = requestParts(messages[1].content);
  assert.equal(header.pageCount, 2);
  assert.ok(body.includes(documentText));
  assert.match(messages[0].content, /Read the entire document/);
  assert.match(header.requestedFields[0].guidance, /Total Due/);
});
