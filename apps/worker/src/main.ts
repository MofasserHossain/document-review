import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { Queue, Worker } from 'bullmq';

import { db, Prisma } from '@review/core/db';
import { validateFields } from '@review/core/evidence';
import { baselineVersion, unchangedEvidence } from '@review/core/reviews';
import { deleteObject, readPdf } from '@review/core/storage';

import { extractWithModel } from './extraction/model.ts';
import {
  isPdfOutputLimit,
  maxExtractionTextBytes,
  pdfParseTimeoutMs,
  validateParsedPdfText,
} from './extraction/pdf-text.ts';
import { buildExtractionPrompt } from './extraction/prompt.ts';
import { extractionDefinitionsSchema, extractionRequestSchema } from './extraction/schema.ts';

const apiKey = process.env.OPENAI_API_KEY ?? '';
if (!apiKey) {
  console.error(
    'OpenAI configuration is missing. Set OPENAI_API_KEY in .env, then run docker compose up -d web worker.',
  );
  process.exit(0);
}

const redis = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
const connection = { host: redis.hostname, port: Number(redis.port || 6379) };
const queue = new Queue<{ versionId: string }>('extraction', {
  connection: { ...connection, maxRetriesPerRequest: 1, enableOfflineQueue: false },
});
queue.on('error', (error) => console.error('Queue connection error', error));
const exec = promisify(execFile);
const definitions = extractionDefinitionsSchema.parse(
  JSON.parse(
    await readFile(new URL('../../../fixtures/expected-fields.json', import.meta.url), 'utf8'),
  ),
);
const model = process.env.OPENAI_MODEL ?? 'gpt-5.4-mini';

// A live worker renews its claim. A killed worker's claim expires quickly, and the attempt limit
// stops a stuck call from renewing forever.
const leaseMs = 30_000;
const leaseRenewalMs = 10_000;
const attemptLimitMs = 180_000;
// A finalize that started just before expiry gets this long before the sweep fails its upload.
const uploadExpiryGraceMs = 30_000;
const activeAttempts = new Map<string, AbortController>();
let stopping = false;

function abortReason(signal: AbortSignal) {
  return signal.reason instanceof Error ? signal.reason : new Error('Extraction was stopped.');
}

async function parsePdf(bytes: Buffer, signal: AbortSignal) {
  const dir = await mkdtemp(join(tmpdir(), 'review-pdf-'));
  try {
    const path = join(dir, 'source.pdf');
    await writeFile(path, bytes);
    const { stdout } = await exec('pdftotext', ['-layout', path, '-'], {
      timeout: pdfParseTimeoutMs,
      maxBuffer: maxExtractionTextBytes,
      signal,
    });
    return validateParsedPdfText(stdout);
  } catch (error) {
    if (signal.aborted) {
      throw abortReason(signal);
    }
    if (isPdfOutputLimit(error)) {
      throw new Error('The PDF text exceeds the 1 MiB extraction limit.');
    }
    if (error instanceof Error && 'killed' in error && error.killed === true) {
      throw new Error('PDF parsing exceeded 15 seconds.');
    }
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function renewLease(versionId: string, attemptId: string, controller: AbortController) {
  try {
    const renewed = await db.documentVersion.updateMany({
      where: { id: versionId, status: 'EXTRACTING', activeAttempt: attemptId },
      data: { leaseUntil: new Date(Date.now() + leaseMs) },
    });
    if (!renewed.count) {
      controller.abort(new Error('The extraction claim was lost.'));
    }
  } catch (error) {
    console.error('Lease renewal failed', { versionId, attemptId, error });
  }
}

// A stopping worker hands its version back at once instead of leaving it to the lease.
async function releaseAttempt(versionId: string, attemptId: string) {
  await db.$transaction(async (tx) => {
    const released = await tx.documentVersion.updateMany({
      where: { id: versionId, status: 'EXTRACTING', activeAttempt: attemptId },
      data: { status: 'QUEUED', activeAttempt: null, leaseUntil: null },
    });
    if (released.count) {
      await tx.extractionAttempt.update({
        where: { id: attemptId },
        data: { failure: 'Worker stopped; extraction requeued.', finishedAt: new Date() },
      });
    }
  });
}

function failureMessage(error: unknown, signal: AbortSignal) {
  if (
    signal.aborted &&
    signal.reason instanceof DOMException &&
    signal.reason.name === 'TimeoutError'
  ) {
    return `Extraction took longer than ${attemptLimitMs / 60_000} minutes.`;
  }
  return error instanceof Error ? error.message.split('\n')[0].slice(0, 300) : 'Extraction failed.';
}

async function extract(versionId: string) {
  if (stopping) {
    return;
  }
  const attemptId = randomUUID();
  const claimed = await db.$transaction(async (tx) => {
    const result = await tx.documentVersion.updateMany({
      where: { id: versionId, status: 'QUEUED' },
      data: {
        status: 'EXTRACTING',
        failure: null,
        activeAttempt: attemptId,
        leaseUntil: new Date(Date.now() + leaseMs),
      },
    });
    if (!result.count) {
      return null;
    }
    await tx.extractionAttempt.create({ data: { id: attemptId, versionId, model } });
    return tx.documentVersion.findUniqueOrThrow({
      where: { id: versionId },
      include: { document: true },
    });
  });
  if (!claimed) {
    return;
  }

  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(attemptLimitMs)]);
  activeAttempts.set(attemptId, controller);
  const renewal = setInterval(
    () => void renewLease(versionId, attemptId, controller),
    leaseRenewalMs,
  );
  try {
    const text = await parsePdf(await readPdf(claimed.objectKey, signal), signal);
    const documentType = extractionRequestSchema.shape.documentType.parse(claimed.document.type);
    const { expectedFields, documentText } = extractionRequestSchema.parse({
      documentType,
      expectedFields: definitions[documentType],
      documentText: text,
    });
    const prompt = buildExtractionPrompt({ documentType, expectedFields, documentText });
    await db.extractionAttempt.update({
      where: { id: attemptId },
      data: { prompt: { version: prompt.version, messages: [...prompt.messages] } },
    });
    const fields = await extractWithModel({
      apiKey,
      baseURL: process.env.OPENAI_API_URL,
      model,
      prompt,
      fieldKeys: expectedFields.map(({ field }) => field),
      recordResponse: async (response) => {
        await db.extractionAttempt.update({ where: { id: attemptId }, data: { response } });
      },
      signal,
    });
    const values = validateFields(expectedFields, fields, text);
    await db.$transaction(async (tx) => {
      const owned = await tx.documentVersion.updateMany({
        where: {
          id: versionId,
          status: 'EXTRACTING',
          activeAttempt: attemptId,
          leaseUntil: { gt: new Date() },
        },
        data: { parsedText: text, status: 'EXTRACTED', activeAttempt: null, leaseUntil: null },
      });
      if (!owned.count) {
        return;
      }
      const earlier = await tx.documentVersion.findMany({
        where: { documentId: claimed.documentId, number: { lt: claimed.number } },
        select: { id: true, number: true, status: true },
      });
      const baseline = baselineVersion(earlier, claimed.number);
      const priorValues = baseline
        ? await tx.extractedField.findMany({
            where: { versionId: baseline.id },
            include: { review: true },
          })
        : [];
      const priorFields = new Map(priorValues.map((field) => [field.field, field]));
      for (const field of values) {
        const prior = priorFields.get(field.field);
        const carried = unchangedEvidence(prior?.evidence, field.evidence) ? prior?.review : null;
        await tx.extractedField.create({
          data: {
            ...field,
            value: field.value ?? undefined,
            versionId,
            review: carried
              ? {
                  create: {
                    decision: carried.decision,
                    reviewedValue: carried.reviewedValue ?? Prisma.DbNull,
                    note: carried.note,
                    carriedFrom: carried.id,
                  },
                }
              : undefined,
          },
        });
      }
      await tx.extractionAttempt.update({
        where: { id: attemptId },
        data: { finishedAt: new Date() },
      });
    });
  } catch (error) {
    if (stopping && controller.signal.aborted) {
      await releaseAttempt(versionId, attemptId);
      return;
    }
    console.error('Extraction failed', { versionId, attemptId, error });
    const failure = failureMessage(error, signal);
    await db.$transaction(async (tx) => {
      const owned = await tx.documentVersion.updateMany({
        where: {
          id: versionId,
          status: 'EXTRACTING',
          activeAttempt: attemptId,
          leaseUntil: { gt: new Date() },
        },
        data: { status: 'FAILED', failure, activeAttempt: null, leaseUntil: null },
      });
      if (owned.count) {
        await tx.extractionAttempt.update({
          where: { id: attemptId },
          data: { failure, finishedAt: new Date() },
        });
      }
    });
  } finally {
    clearInterval(renewal);
    activeAttempts.delete(attemptId);
  }
}

const worker = new Worker<{ versionId: string }>(
  'extraction',
  (job) => extract(job.data.versionId),
  { connection },
);
worker.on('error', (error) => console.error('Worker error', error));

// An upload that never finished stops showing as in progress once its signed URL expires.
async function failExpiredUploads() {
  const abandoned = await db.uploadDocument.findMany({
    where: { status: 'UPLOADING', expiresAt: { lt: new Date(Date.now() - uploadExpiryGraceMs) } },
    select: { id: true, stagingKey: true },
    take: 100,
  });
  for (const upload of abandoned) {
    const failed = await db.uploadDocument.updateMany({
      where: { id: upload.id, status: 'UPLOADING' },
      data: { status: 'FAILED', failure: 'The upload expired before it was finished.' },
    });
    if (failed.count && upload.stagingKey) {
      await deleteObject(upload.stagingKey).catch((error) =>
        console.error('Staging cleanup failed', error),
      );
    }
  }
}

let reconciling = false;
async function reconcile() {
  if (reconciling) {
    return;
  }
  reconciling = true;
  try {
    const expired = await db.documentVersion.findMany({
      where: { status: 'EXTRACTING', leaseUntil: { lte: new Date() } },
      select: { id: true, activeAttempt: true },
    });
    for (const version of expired) {
      await db.$transaction(async (tx) => {
        const reclaimed = await tx.documentVersion.updateMany({
          where: {
            id: version.id,
            status: 'EXTRACTING',
            activeAttempt: version.activeAttempt,
            leaseUntil: { lte: new Date() },
          },
          data: { status: 'QUEUED', activeAttempt: null, leaseUntil: null },
        });
        if (reclaimed.count && version.activeAttempt) {
          await tx.extractionAttempt.update({
            where: { id: version.activeAttempt },
            data: { failure: 'Worker claim expired.', finishedAt: new Date() },
          });
        }
      });
    }
    await failExpiredUploads();
    const versions = await db.documentVersion.findMany({
      where: { status: 'QUEUED' },
      select: { id: true },
    });
    for (const version of versions) {
      await queue.add(
        'extract',
        { versionId: version.id },
        { jobId: version.id, removeOnComplete: true, removeOnFail: true },
      );
    }
  } catch (error) {
    console.error('Queue reconciliation failed', error);
  } finally {
    reconciling = false;
  }
}

const timer = setInterval(() => void reconcile(), 2000);
void reconcile();

async function shutdown() {
  stopping = true;
  clearInterval(timer);
  for (const controller of activeAttempts.values()) {
    controller.abort(new Error('Worker stopped.'));
  }
  await worker.close();
  await queue.close();
  await db.$disconnect();
}
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());
