import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';

const base = process.env.REVIEW_URL ?? 'http://localhost:3000';

async function api(path, body, expected = 200) {
  const response = await fetch(
    new URL(path, base),
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  const data = await response.json();
  assert.equal(response.status, expected, JSON.stringify(data));
  return data;
}

async function upload(file, documentId) {
  const intent = await api(
    '/api/upload-intents',
    { type: 'invoice', filename: file, documentId },
    201,
  );
  const bytes = await readFile(new URL(`../fixtures/documents/${file}`, import.meta.url));
  const origin = process.env.REVIEW_ORIGIN ?? base;
  const preflight = await fetch(intent.url, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'PUT',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  assert.ok(preflight.ok, await preflight.text());
  assert.ok([origin, '*'].includes(preflight.headers.get('Access-Control-Allow-Origin')));
  const response = await fetch(intent.url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf', Origin: origin },
    body: bytes,
  });
  assert.equal(response.ok, true, await response.text());
  assert.ok([origin, '*'].includes(response.headers.get('Access-Control-Allow-Origin')));
  const path = documentId ? `/documents/${documentId}/versions` : '/documents';
  const [one, two] = await Promise.all([
    api(path, { uploadId: intent.uploadId }, 202),
    api(path, { uploadId: intent.uploadId }, 202),
  ]);
  assert.equal(one.id, two.id);
  assert.equal(one.currentVersion.id, two.currentVersion.id);
  const overwritten = await fetch(intent.url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf' },
    body: '%PDF-test-replay',
  });
  assert.ok(overwritten.ok, await overwritten.text());
  const finalized = await fetch(
    new URL(`/documents/${one.id}/pdf?version=${one.currentVersion.id}`, base),
  );
  assert.deepEqual(
    Buffer.from(await finalized.arrayBuffer()),
    bytes,
    'Signed URL replay changed the accepted PDF.',
  );
  return one;
}

async function extracted(documentId) {
  for (let round = 0; round < 120; round++) {
    const { currentVersion } = await api(`/documents/${documentId}`);
    assert.notEqual(currentVersion.status, 'failed', currentVersion.failure);
    if (currentVersion.status === 'extracted') return currentVersion;
    await setTimeout(1000);
  }
  throw new Error('Waiting for extraction timed out.');
}

const uploaded = await upload('invoice-001.pdf');
assert.equal('objectKey' in uploaded, false, 'Upload responses must not expose storage keys.');
const opened = await api(`/documents/${uploaded.id}`);
assert.equal(opened.id, uploaded.id);
assert.equal(opened.currentVersion.id, uploaded.currentVersion.id);
assert.ok(['queued', 'extracting', 'extracted'].includes(opened.status), opened.status);
const original = await extracted(uploaded.id);
assert.equal(original.values.length, 5);
for (const field of original.values) {
  assert.ok(field.evidence && field.value !== null, field.field);
  await api(
    `/values/${field.id}/review`,
    field.field === 'vendor_name'
      ? { decision: 'correct', value: 'Meridian Office Supplies LLC', note: 'Verified supplier' }
      : { decision: 'approve' },
  );
}
await upload('invoice-001.v2.pdf', uploaded.id);
const revision = await extracted(uploaded.id);
assert.deepEqual(revision.progress, { pending: 2, approved: 0, corrected: 0, carriedOver: 3 });
assert.deepEqual(
  revision.values
    .filter((field) => field.previous)
    .map((field) => field.field)
    .sort(),
  ['due_date', 'total_amount'],
);
assert.equal(
  revision.values.find((field) => field.field === 'vendor_name')?.review?.note,
  'Verified supplier',
);
for (const [key, before, after] of [
  ['due_date', '2025-10-14', '2025-11-13'],
  ['total_amount', '5230.29', '6126.45'],
]) {
  const field = revision.values.find((candidate) => candidate.field === key);
  assert.equal(field.previous.value, before);
  assert.equal(field.value, after);
}
const previous = await api(`/documents/${uploaded.id}?version=${original.id}`);
assert.equal(previous.selectedVersion.number, 1);
const superseded = await api(
  `/values/${original.values[0].id}/review`,
  { decision: 'correct', value: 'Edited history' },
  409,
);
assert.match(superseded.error, /superseded/);
assert.deepEqual(
  (await api(`/documents/${uploaded.id}?version=${original.id}`)).selectedVersion.values[0].review,
  previous.selectedVersion.values[0].review,
);
const pdf = await fetch(new URL(`/documents/${uploaded.id}/pdf?version=${original.id}`, base));
assert.equal(pdf.headers.get('Content-Type'), 'application/pdf');
assert.equal(
  Buffer.from(await pdf.arrayBuffer())
    .subarray(0, 5)
    .toString(),
  '%PDF-',
);
console.log(
  'Signed upload, concurrent finalization, review, v2 carry-over, and historical PDF passed.',
);

const form = new FormData();
form.set('type', 'invoice');
const fixture = await readFile(new URL('../fixtures/documents/invoice-001.pdf', import.meta.url));
form.set('file', new Blob([fixture], { type: 'application/pdf' }), 'invoice-multipart.pdf');
const multipart = await fetch(new URL('/documents', base), { method: 'POST', body: form });
assert.equal(multipart.status, 202);
console.log('Multipart upload passed.');
