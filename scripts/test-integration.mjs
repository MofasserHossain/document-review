import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { setTimeout } from 'node:timers/promises';

const name = `pdf-review-test-${randomBytes(5).toString('hex')}`;

async function reservePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server;
}

const [webPort, bucketPort] = await Promise.all([reservePort(), reservePort()]);
const env = {
  ...process.env,
  MOCK_MODEL_DELAY_MS: '0',
  SEED_FIXTURES: '1',
  REVIEW_IMAGE: `local/${name}`,
  REVIEW_WEB_PORT: String(webPort.address().port),
  REVIEW_BUCKET_PORT: String(bucketPort.address().port),
};
await Promise.all(
  [webPort, bucketPort].map((server) => new Promise((resolve) => server.close(resolve))),
);
const base = `http://localhost:${env.REVIEW_WEB_PORT}`;
const options = { env, encoding: 'utf8', timeout: 240000 };
const docker = (...args) =>
  execFileSync(
    'docker',
    [
      'compose',
      '--project-directory',
      '.',
      '-p',
      name,
      '-f',
      'devservices/compose.yaml',
      '-f',
      'devservices/compose.test.yaml',
      ...args,
    ],
    options,
  );
const fixture = await readFile(new URL('../fixtures/documents/invoice-001.pdf', import.meta.url));

async function waitFor(description, check, seconds = 45) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const result = await check();
    if (result) return result;
    await setTimeout(250);
  }
  throw new Error(`Timed out: ${description}`);
}

async function waitForWeb() {
  await waitFor('web service', async () => {
    try {
      return (await fetch(base + '/api/documents', { signal: AbortSignal.timeout(2000) })).ok;
    } catch {
      return false;
    }
  });
}

async function api(path, init, status = 200) {
  const response = await fetch(base + path, { ...init, signal: AbortSignal.timeout(10000) });
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return body;
}

function multipart(path = '/documents', bytes = fixture, type = 'invoice') {
  const body = new FormData();
  body.set('type', type);
  body.set('file', new Blob([bytes], { type: 'application/pdf' }), 'test.pdf');
  return { path, init: { method: 'POST', body } };
}

async function upload(status = 202, path, bytes, type) {
  const request = multipart(path, bytes, type);
  return api(request.path, request.init, status);
}

function version(id, status) {
  return waitFor(`${id} to become ${status}`, async () => {
    const { currentVersion } = await api(`/documents/${id}`);
    if (currentVersion.status !== status) {
      assert.notEqual(currentVersion.status, 'failed', currentVersion.failure);
      return false;
    }
    return currentVersion;
  });
}

function mockMode(mode) {
  docker(
    'exec',
    '-T',
    'mock-model',
    'node',
    '-e',
    `fetch("http://localhost:8080/test-mode/${mode}",{method:"POST"}).then(r=>{if(!r.ok)process.exitCode=1})`,
  );
}

try {
  console.log(`Starting isolated test stack ${name}`);
  docker('build', 'web');
  docker('up', '-d', '--no-build');
  await waitForWeb();
  const seeded = await api('/documents');
  assert.deepEqual(seeded.map((doc) => doc.id).sort(), [
    'doc-invoice-001',
    'doc-lease-001',
    'doc-report-001',
  ]);
  const [invoice, lease, market] = await Promise.all(
    seeded.map((doc) => version(doc.id, 'extracted')),
  ).then((results) =>
    ['doc-invoice-001', 'doc-lease-001', 'doc-report-001'].map(
      (id) => results[seeded.findIndex((doc) => doc.id === id)],
    ),
  );
  assert.equal(invoice.values.length, 5);
  assert.equal(
    seeded.every((doc) => doc.versions[0].number === 1),
    true,
  );
  assert.ok(lease.values.find((field) => field.field === 'term_months')?.evidence.includes('\n'));
  assert.equal(lease.values.filter((field) => field.value !== null).length, 5);
  assert.equal(market.values.find((field) => field.field === 'vacancy_rate').value, 4.2);
  const income = market.values.find((field) => field.field === 'median_household_income');
  assert.equal(income.value, null);
  assert.ok(income.gapReason);
  console.log('Seeded documents, multiline lease evidence, and missing market income passed.');

  execFileSync(process.execPath, ['scripts/smoke-review.mjs'], {
    ...options,
    env: {
      ...env,
      REVIEW_URL: base,
      REVIEW_ORIGIN: `http://lune.localhost:${env.REVIEW_WEB_PORT}`,
    },
    stdio: 'inherit',
  });

  const multiPage = Buffer.from(
    docker(
      'exec',
      '-T',
      'worker',
      'sh',
      '-ec',
      `file=$(mktemp); trap 'rm -f "$file"' EXIT; pdfunite /app/fixtures/documents/lease-excerpt-001.pdf /app/fixtures/documents/invoice-001.pdf "$file"; base64 "$file"`,
    ),
    'base64',
  );
  const fromLaterPage = await upload(202, '/documents', multiPage);
  const multiPageResult = await version(fromLaterPage.documentId, 'extracted');
  assert.equal(
    multiPageResult.values.find((field) => field.field === 'total_amount').value,
    '5230.29',
  );
  console.log('Multi-page PDF extracted invoice evidence from the second page.');

  const overLimit = await api(
    '/api/upload-intents',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'invoice',
        filename: 'large.pdf',
        size: 10 * 1024 * 1024 + 1,
      }),
    },
    413,
  );
  assert.match(overLimit.error, /10 MiB/);

  const tooManyPages = Buffer.from(
    docker(
      'exec',
      '-T',
      'worker',
      'sh',
      '-ec',
      `file=$(mktemp); trap 'rm -f "$file"' EXIT
      for page in $(seq 1 51); do set -- "$@" /app/fixtures/documents/invoice-001.pdf; done
      pdfunite "$@" "$file"; base64 "$file"`,
    ),
    'base64',
  );
  const longPdf = await upload(202, '/documents', tooManyPages);
  assert.match((await version(longPdf.documentId, 'failed')).failure, /50-page extraction limit/);
  console.log('Oversized upload and 51-page extraction limits passed.');

  await upload(400, '/documents', fixture, 'unknown');
  await upload(422, '/documents', Buffer.from('invalid bytes'));
  const corrupt = await upload(202, '/documents', Buffer.from('%PDF-unparseable'));
  assert.ok((await version(corrupt.documentId, 'failed')).failure);

  mockMode('invented-quote');
  const hallucinated = await upload();
  const gapped = await version(hallucinated.documentId, 'extracted');
  assert.match(gapped.values.find((field) => field.field === 'due_date').gapReason, /verbatim/);
  assert.equal(gapped.values.find((field) => field.field === 'due_date').value, null);

  mockMode('error');
  const retry = await upload();
  assert.ok((await version(retry.documentId, 'failed')).failure);
  mockMode('normal');
  await api(`/documents/${retry.documentId}/retry`, { method: 'POST' }, 202);
  assert.equal((await version(retry.documentId, 'extracted')).values.length, 5);
  console.log(
    'Invalid upload, parsing failure, invented evidence, and provider failure/retry passed.',
  );

  const reviewed = (await api('/documents')).find((doc) => doc.versions[0].number === 2);
  const progressPath = `/documents/${reviewed.id}/progress`;
  const progress = await api(progressPath);
  const reviewedPath = `/documents/${reviewed.id}`;
  const reviewedSnapshot = await api(reviewedPath);
  const failedPath = `/documents/${corrupt.documentId}`;
  const failedSnapshot = await api(failedPath);
  mockMode('slow');
  // The API helper times out in 10 seconds, while the provider deliberately waits 12.
  const interrupted = await upload();
  assert.equal(interrupted.status, 'queued');
  await version(interrupted.documentId, 'extracting');
  await upload(409, `/documents/${interrupted.documentId}/versions`);
  docker('kill', '-s', 'SIGKILL', 'worker');
  assert.match(docker('exec', '-T', 'redis', 'redis-cli', 'FLUSHALL'), /OK/);
  assert.deepEqual(await api(progressPath), progress);
  assert.match(interrupted.id, /^[a-f0-9-]{36}$/);
  const sql = (...args) =>
    docker(
      'exec',
      '-T',
      'postgres',
      'psql',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'review',
      '-d',
      'review',
      ...args,
    );
  sql(
    '-c',
    `UPDATE "DocumentVersion" SET "leaseUntil" = now() - interval '1 second' WHERE id = '${interrupted.id}'`,
  );
  docker('stop');
  docker('up', '-d', '--no-build');
  await waitForWeb();
  assert.deepEqual(await api(progressPath), progress);
  assert.deepEqual(await api(reviewedPath), reviewedSnapshot);
  assert.deepEqual(await api(failedPath), failedSnapshot);
  const recovered = await version(interrupted.documentId, 'extracted');
  assert.equal(recovered.values.length, 5);
  assert.equal(new Set(recovered.values.map((field) => field.field)).size, 5);
  assert.equal(
    sql(
      '-Atc',
      `SELECT count(*) FROM "ExtractionAttempt" WHERE "versionId" = '${interrupted.id}'`,
    ).trim(),
    '2',
  );
  assert.equal(
    sql(
      '-Atc',
      `SELECT count(*) FROM "ExtractionAttempt" WHERE "versionId" = '${interrupted.id}' AND "prompt" IS NOT NULL AND "response" IS NOT NULL AND "finishedAt" IS NOT NULL`,
    ).trim(),
    '1',
  );
  console.log(
    'Full-stack restart preserved values, reviews, and failures. Recovered attempt saved its prompt and raw response.',
  );
  docker(
    'exec',
    '-T',
    '-w',
    '/app/apps/worker',
    'worker',
    'node',
    '--input-type=module',
    '-e',
    `import { Queue, QueueEvents } from 'bullmq';
     const connection = { host: 'redis', port: 6379 };
     const queue = new Queue('extraction', { connection });
     const events = new QueueEvents('extraction', { connection });
     try {
       await events.waitUntilReady();
       const jobs = await Promise.all(['duplicate-one','duplicate-two'].map(jobId =>
         queue.add('extract', { versionId: '${interrupted.id}' }, { jobId })));
       await Promise.all(jobs.map(job => job.waitUntilFinished(events, 10000)));
     } finally {
       await events.close();
       await queue.close();
     }`,
  );
  assert.equal(
    sql(
      '-Atc',
      `SELECT count(*) FROM "ExtractionAttempt" WHERE "versionId" = '${interrupted.id}'`,
    ).trim(),
    '2',
  );
  assert.deepEqual((await version(interrupted.documentId, 'extracted')).values, recovered.values);

  docker('stop', 'redis');
  const missed = await upload();
  assert.equal((await api(`/documents/${missed.documentId}`)).currentVersion.status, 'queued');
  docker('start', 'redis');
  assert.equal((await version(missed.documentId, 'extracted')).values.length, 5);

  docker('restart', 'bucket');
  await waitFor('PDF storage after restart', async () => {
    const response = await fetch(`${base}/documents/doc-invoice-001/pdf`);
    if (!response.ok) return false;
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), fixture);
    return true;
  });
  console.log(
    'Revision conflict, worker loss, Redis outage and flush, duplicate delivery, and persistent PDF storage passed.',
  );
  if (process.argv.includes('--browser')) {
    const { reviewInBrowser } = await import('./browser-review.mjs');
    await reviewInBrowser(base);
  }
} catch (error) {
  try {
    console.error(docker('logs', '--tail=25', 'web', 'worker', 'setup', 'mock-model'));
  } catch {
    /* Keep the original test failure. */
  }
  throw error;
} finally {
  docker('down', '--volumes', '--remove-orphans');
  try {
    execFileSync('docker', ['image', 'rm', env.REVIEW_IMAGE], options);
  } catch {
    console.warn(`Could not remove test image ${env.REVIEW_IMAGE}.`);
  }
}
