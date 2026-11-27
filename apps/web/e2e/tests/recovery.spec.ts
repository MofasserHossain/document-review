import { randomBytes } from 'node:crypto';

import {
  api,
  baseURL,
  json,
  settled,
  upload,
  waitFor,
  waitForWeb,
  type DocumentDetail,
} from '../helpers/api';
import { sampleBytes } from '../helpers/fixtures';
import { docker, mockMode, sql } from '../helpers/stack';
import { expect, test } from '../helpers/test';

const attempts = (versionId: string, condition = 'TRUE') =>
  sql(
    `SELECT count(*) FROM "ExtractionAttempt" WHERE "versionId" = '${versionId}' AND ${condition}`,
  );

test.afterEach(() => {
  mockMode('normal');
});

test('keeps results and finishes in-flight work after a worker kill, Redis flush and restart', async () => {
  const reviewed = await upload(sampleBytes('invoice-001.pdf'));
  for (const field of (await settled(reviewed.id, 'extracted')).values) {
    await api(`/values/${field.id}/review`, json({ decision: 'approve' }));
  }
  await upload(sampleBytes('invoice-001.v2.pdf'), { path: `/documents/${reviewed.id}/versions` });
  await settled(reviewed.id, 'extracted');
  const failed = await upload(Buffer.from('%PDF-unparseable'));
  await settled(failed.id, 'failed');
  const durable = [
    `/documents/${reviewed.id}/progress`,
    `/documents/${reviewed.id}`,
    `/documents/${failed.id}`,
  ];
  const before = await Promise.all(durable.map((path) => api<unknown>(path)));

  mockMode('slow');
  const interrupted = await upload(sampleBytes('invoice-001.pdf'));
  expect(interrupted.status).toBe('queued');
  await settled(interrupted.id, 'extracting');
  docker('kill', '-s', 'SIGKILL', 'worker');
  expect(docker('exec', '-T', 'redis', 'redis-cli', 'FLUSHALL')).toMatch(/OK/);
  docker('stop');
  docker('up', '-d', '--no-build');
  await waitForWeb();

  expect(await Promise.all(durable.map((path) => api<unknown>(path)))).toEqual(before);
  // The killed worker's 30-second lease expires, then the reconciler requeues the version.
  const recovered = await settled(interrupted.id, 'extracted', 90);
  expect(new Set(recovered.values.map((field) => field.field)).size).toBe(5);
  const versionId = interrupted.currentVersion.id;
  expect(attempts(versionId)).toBe('2');
  expect(
    attempts(
      versionId,
      '"prompt" IS NOT NULL AND "response" IS NOT NULL AND "finishedAt" IS NOT NULL',
    ),
  ).toBe('1');
});

test('ignores duplicate deliveries of a finished extraction job', async () => {
  const finished = await upload(sampleBytes('invoice-001.pdf'));
  const done = await settled(finished.id, 'extracted');
  const jobIds = ['a', 'b'].map(
    (suffix) => `duplicate-${randomBytes(4).toString('hex')}-${suffix}`,
  );
  docker(
    'exec',
    '-T',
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
       const jobs = await Promise.all(${JSON.stringify(jobIds)}.map((jobId) =>
         queue.add('extract', { versionId: '${finished.currentVersion.id}' }, { jobId })));
       await Promise.all(jobs.map((job) => job.waitUntilFinished(events, 10000)));
     } finally {
       await events.close();
       await queue.close();
     }`,
  );
  expect(attempts(finished.currentVersion.id)).toBe('1');
  expect((await settled(finished.id, 'extracted')).values).toEqual(done.values);
});

test('a stopped worker requeues its version at once and the next worker completes it', async () => {
  mockMode('slow');
  const stopped = await upload(sampleBytes('invoice-001.pdf'));
  await settled(stopped.id, 'extracting');
  docker('stop', 'worker');
  expect((await api<DocumentDetail>(`/documents/${stopped.id}`)).status).toBe('queued');
  expect(
    sql(
      `SELECT failure FROM "ExtractionAttempt" WHERE "versionId" = '${stopped.currentVersion.id}'`,
    ),
  ).toMatch(/Worker stopped; extraction requeued/);
  mockMode('normal');
  docker('start', 'worker');
  expect((await settled(stopped.id, 'extracted')).values).toHaveLength(5);
});

// The brief's own check. Compose restarts every service at once, so the worker's hand-back can lose
// the race with Postgres's shutdown. The 30-second lease then requeues the version instead.
test('docker compose restart mid-extraction completes the version once', async () => {
  mockMode('slow');
  const interrupted = await upload(sampleBytes('invoice-001.pdf'));
  await settled(interrupted.id, 'extracting');
  docker('restart');
  await waitForWeb();
  const recovered = await settled(interrupted.id, 'extracted', 90);
  expect(new Set(recovered.values.map((field) => field.field)).size).toBe(5);
  const outcomes = sql(
    `SELECT coalesce(failure, 'published') FROM "ExtractionAttempt" WHERE "versionId" = '${interrupted.currentVersion.id}' ORDER BY "startedAt"`,
  ).split('\n');
  expect(outcomes.length).toBeGreaterThan(1);
  expect(outcomes.at(-1)).toBe('published');
  for (const outcome of outcomes.slice(0, -1)) {
    expect(outcome).toMatch(/^Worker (stopped; extraction requeued|claim expired)\.$/);
  }
});

test('accepts uploads while Redis is down and extracts them once it returns', async () => {
  docker('stop', 'redis');
  const missed = await (async () => {
    try {
      const accepted = await upload(sampleBytes('invoice-001.pdf'));
      const detail = await api<DocumentDetail>(`/documents/${accepted.id}`);
      expect(detail.currentVersion.status).toBe('queued');
      return accepted;
    } finally {
      docker('start', 'redis');
    }
  })();
  expect((await settled(missed.id, 'extracted')).values).toHaveLength(5);
});

test('answers with a JSON error while Postgres is down and serves again once it returns', async () => {
  docker('stop', 'postgres');
  try {
    const outage = await api<{ error: string }>('/api/documents', undefined, 500);
    expect(outage.error).toBe('The request could not be processed.');
  } finally {
    docker('start', 'postgres');
  }
  await waitForWeb();
});

test('keeps stored PDFs across a bucket restart', async () => {
  docker('restart', 'bucket');
  const stored = await waitFor('the bucket to serve PDFs again', async () => {
    const response = await fetch(new URL('/documents/doc-invoice-001/pdf', baseURL()));
    return response.ok ? Buffer.from(await response.arrayBuffer()) : false;
  });
  expect(stored.equals(sampleBytes('invoice-001.pdf'))).toBe(true);
});
