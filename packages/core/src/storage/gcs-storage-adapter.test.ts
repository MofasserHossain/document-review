import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';

import { GcsStorageAdapter, gcsConfigFromEnv } from './gcs-storage-adapter.ts';

// A throwaway key: V4 signing happens locally, so production signing runs without Google.
function serviceAccount() {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    client_email: 'review@example-project.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

await test('signs a V4 PUT URL for the browser on Google Cloud Storage', async () => {
  const adapter = new GcsStorageAdapter({ bucket: 'documents', credentials: serviceAccount() });

  const upload = await adapter.signUpload('staging/abc', 'application/pdf', 300);

  assert.equal(upload.method, 'PUT');
  assert.deepEqual(upload.headers, { 'Content-Type': 'application/pdf' });
  const url = new URL(upload.url);
  assert.equal(
    `${url.origin}${url.pathname}`,
    'https://storage.googleapis.com/documents/staging/abc',
  );
  assert.equal(url.searchParams.get('X-Goog-Algorithm'), 'GOOG4-RSA-SHA256');
  assert.equal(url.searchParams.get('X-Goog-Expires'), '300');
  assert.equal(url.searchParams.get('X-Goog-SignedHeaders'), 'content-type;host');
  assert.match(
    url.searchParams.get('X-Goog-Credential') ?? '',
    /^review@example-project\.iam\.gserviceaccount\.com\//,
  );
});

await test("gives the browser the emulator's media upload URL", async () => {
  const adapter = new GcsStorageAdapter({
    bucket: 'documents',
    projectId: 'local-review',
    emulator: { endpoint: 'http://bucket:4443', publicEndpoint: 'http://localhost:9000' },
  });

  assert.deepEqual(await adapter.signUpload('staging/abc', 'application/pdf', 300), {
    url: 'http://localhost:9000/upload/storage/v1/b/documents/o?uploadType=media&name=staging%2Fabc',
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
  });
});

await test('reads local emulator settings and ignores any service-account key', () => {
  assert.deepEqual(
    gcsConfigFromEnv({
      GCS_EMULATOR_ENDPOINT: 'http://bucket:4443',
      GCS_EMULATOR_PUBLIC_ENDPOINT: 'http://localhost:9000',
      GCS_BUCKET: '',
      GCP_SERVICE_ACCOUNT_KEY: 'base64-encoded-service-account-json',
    }),
    {
      bucket: 'documents',
      projectId: 'local-review',
      credentials: undefined,
      emulator: { endpoint: 'http://bucket:4443', publicEndpoint: 'http://localhost:9000' },
    },
  );
});

await test('requires a bucket name outside the emulator', () => {
  for (const env of [{}, { GCS_EMULATOR_ENDPOINT: '', GCS_BUCKET: '' }]) {
    assert.throws(
      () => gcsConfigFromEnv(env),
      /Set GCS_BUCKET to the private bucket that stores PDFs/,
    );
  }
});

await test('reads a production bucket and service-account key from the environment', () => {
  const key = { client_email: 'review@acme.iam.gserviceaccount.com', private_key: 'pem' };

  assert.deepEqual(
    gcsConfigFromEnv({
      GCS_BUCKET: 'acme-review-pdfs',
      GCP_PROJECT_ID: 'acme',
      GCP_SERVICE_ACCOUNT_KEY: Buffer.from(JSON.stringify(key)).toString('base64'),
      GCS_EMULATOR_ENDPOINT: '',
    }),
    { bucket: 'acme-review-pdfs', projectId: 'acme', credentials: key, emulator: undefined },
  );
  assert.throws(
    () => gcsConfigFromEnv({ GCS_BUCKET: 'acme-review-pdfs', GCP_SERVICE_ACCOUNT_KEY: 'not-json' }),
    /GCP_SERVICE_ACCOUNT_KEY must be base64-encoded service-account JSON/,
  );
});
