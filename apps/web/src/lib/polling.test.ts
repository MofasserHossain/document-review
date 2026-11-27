import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RequestError } from './http.ts';
import { detailInProgress, pollWhile, uploadFinished, uploadsInProgress } from './polling.ts';

const loaded = <T>(data: T) => ({ state: { status: 'success', error: null, data } });
const failed = <T>(error: Error, data?: T) => ({ state: { status: 'error', error, data } });

await test('successful document list loads never start polling', () => {
  const poll = pollWhile();
  assert.equal(poll(loaded([{ versions: [{ status: 'queued' }] }])), false);
  assert.equal(poll({ state: { status: 'pending', error: null, data: undefined } }), false);
});

await test('a failed load retries every 3 seconds after a network or server error', () => {
  const poll = pollWhile();
  assert.equal(poll(failed(new TypeError('Failed to fetch'))), 3000);
  assert.equal(poll(failed(new RequestError(500, 'The request could not be processed.'))), 3000);
  // The last loaded data stays, and its own state doesn't change the retry.
  assert.equal(poll(failed(new RequestError(503, 'Unavailable'), [{ status: 'extracted' }])), 3000);
});

await test('a client error is not retried', () => {
  const poll = pollWhile();
  assert.equal(poll(failed(new RequestError(404, 'Document not found.'))), false);
  assert.equal(
    poll(failed(new RequestError(400, 'Invalid version ID.'), [{ status: 'extracting' }])),
    false,
  );
});

await test('the review page polls while its current or selected version is in progress', () => {
  const poll = pollWhile(detailInProgress);
  const detail = (current: string, selected: string) =>
    loaded({ currentVersion: { status: current }, selectedVersion: { status: selected } });
  assert.equal(poll(detail('extracting', 'extracted')), 2000);
  assert.equal(poll(detail('extracted', 'queued')), 2000);
  assert.equal(poll(detail('extracted', 'extracted')), false);
  assert.equal(poll(detail('failed', 'extracted')), false);
});

await test('upload cards poll while an upload is in progress', () => {
  const poll = pollWhile(uploadsInProgress, 4000);
  assert.equal(poll(loaded([{ status: 'failed' }, { status: 'uploading' }])), 4000);
  assert.equal(poll(loaded([{ status: 'queued' }])), 4000);
  assert.equal(poll(loaded([{ status: 'extracting' }])), 4000);
  assert.equal(poll(loaded([{ status: 'failed' }])), false);
  assert.equal(poll(loaded([])), false);
});

await test('an active upload leaving the list triggers a document refresh', () => {
  const uploading = { id: 'upload-1', status: 'uploading' };
  assert.equal(uploadFinished([uploading], []), true);
  assert.equal(uploadFinished([{ ...uploading, status: 'extracting' }], []), true);
  assert.equal(uploadFinished([uploading, { id: 'upload-2', status: 'failed' }], []), true);
  // A failed transfer remains in place until dismissed.
  assert.equal(uploadFinished([uploading], [uploading]), false);
  assert.equal(uploadFinished([uploading], [{ id: 'upload-1', status: 'failed' }]), false);
  assert.equal(uploadFinished([{ id: 'upload-2', status: 'failed' }], []), false);
  assert.equal(uploadFinished(undefined, []), false);
});
