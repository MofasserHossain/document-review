import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RequestError } from './http.ts';
import { detailInProgress, pollWhile } from './polling.ts';

const loaded = <T>(data: T) => ({ state: { status: 'success', error: null, data } });
const failed = <T>(error: Error, data?: T) => ({ state: { status: 'error', error, data } });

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
