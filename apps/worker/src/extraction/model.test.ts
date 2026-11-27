import assert from 'node:assert/strict';
import { test } from 'node:test';

import { extractionRequestSchema, extractionResponseSchema } from './schema.ts';

await test('validates source requests without changing verbatim evidence text', () => {
  const field = { field: 'due_date', type: 'date' };
  const request = {
    documentType: 'invoice',
    expectedFields: [field],
    documentText: '  Due Date:\r\n2025-10-14\n',
  };
  assert.equal(extractionRequestSchema.parse(request).documentText, request.documentText);
  assert.equal(
    extractionRequestSchema.safeParse({ ...request, documentText: '  ' }).success,
    false,
  );
  assert.equal(
    extractionRequestSchema.safeParse({ ...request, expectedFields: [field, field] }).success,
    false,
  );
});

await test('accepts explicit gaps and rejects unknown fields and malformed response shapes', () => {
  const schema = extractionResponseSchema(['due_date']);
  const gap = { field: 'due_date', value: null, evidence: null, gapReason: 'No due date' };
  assert.deepEqual(schema.parse({ fields: [gap] }), { fields: [gap] });
  assert.equal(schema.safeParse({ fields: [{ ...gap, field: 'invoice_number' }] }).success, false);
  assert.equal(schema.safeParse({ fields: [{ ...gap, value: { day: 14 } }] }).success, false);
  assert.equal(schema.safeParse({ fields: [{ field: 'due_date', value: null }] }).success, false);
});

await test('AI SDK sends the strict schema and retains the raw response before validating it', async () => {
  const { extractWithModel } = await import('./model.ts');
  const { buildExtractionPrompt } = await import('./prompt.ts');
  const prompt = buildExtractionPrompt({
    documentType: 'invoice',
    expectedFields: [{ field: 'due_date', type: 'date' }],
    documentText: 'Due Date: 2025-10-14',
  });
  const field = {
    field: 'due_date',
    value: '2025-10-14',
    evidence: 'Due Date: 2025-10-14',
    gapReason: null,
  };

  async function run(
    fields: unknown[],
    baseURL?: string,
    endpoint = 'https://api.openai.com/v1/chat/completions',
  ) {
    const raw = JSON.stringify({
      id: 'fixture-response',
      model: 'gpt-5.4-mini',
      created: 0,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: JSON.stringify({ fields }) },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
    });
    const records: string[] = [];
    const extracted = extractWithModel({
      apiKey: 'test-key',
      baseURL,
      model: 'gpt-5.4-mini',
      prompt,
      fieldKeys: ['due_date'],
      recordResponse: (body) => {
        records.push(body);
        return Promise.resolve();
      },
      fetchResponse: (url, request) => {
        assert.equal(
          typeof url === 'string' ? url : url instanceof URL ? url.href : url.url,
          endpoint,
        );
        assert.ok(typeof request?.body === 'string');
        assert.match(request.body, /"strict":true/);
        assert.match(request.body, /"type":"json_schema"/);
        return Promise.resolve(
          new Response(raw, { headers: { 'Content-Type': 'application/json' } }),
        );
      },
    });
    if (fields[0] === field) {
      assert.deepEqual(await extracted, fields);
    } else {
      await assert.rejects(extracted);
    }
    assert.deepEqual(records, [raw]);
  }

  await run([field]);
  await run(
    [field],
    'https://api.groq.com/openai',
    'https://api.groq.com/openai/v1/chat/completions',
  );
  await run(
    [field],
    'https://api.groq.com/openai/v1/',
    'https://api.groq.com/openai/v1/chat/completions',
  );
  await run([field], 'http://mock-model:8080', 'http://mock-model:8080/v1/chat/completions');
  await run([{ ...field, field: 'unexpected' }]);
});
