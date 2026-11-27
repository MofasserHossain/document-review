import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { Queue, Worker } from 'bullmq';

import { Prisma } from '@review/core/db';
import { db } from '@review/core/db';
import { validateFields } from '@review/core/evidence';
import { unchangedEvidence } from '@review/core/reviews';
import { readPdf } from '@review/core/storage';

import { extractWithModel } from './extraction/model.ts';
import {
  isPdfOutputLimit,
  maxExtractionTextBytes,
  pdfParseTimeoutMs,
  validateParsedPdfText,
} from './extraction/pdf-text.ts';
import { buildExtractionPrompt } from './extraction/prompt.ts';
import { extractionDefinitionsSchema, extractionRequestSchema } from './extraction/schema.ts';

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

async function parsePdf(bytes: Buffer) {
  const dir = await mkdtemp(join(tmpdir(), 'review-pdf-'));
  try {
    const path = join(dir, 'source.pdf');
    await writeFile(path, bytes);
    const { stdout } = await exec('pdftotext', ['-layout', path, '-'], {
      timeout: pdfParseTimeoutMs,
      maxBuffer: maxExtractionTextBytes,
    });
    return validateParsedPdfText(stdout);
  } catch (error) {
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

async function extract(versionId: string) {
  const attemptId = randomUUID();
  const claimed = await db.$transaction(async (tx) => {
    const result = await tx.documentVersion.updateMany({
      where: { id: versionId, status: 'QUEUED' },
      data: {
        status: 'EXTRACTING',
        failure: null,
        activeAttempt: attemptId,
        leaseUntil: new Date(Date.now() + 120000),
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

  try {
    const text = await parsePdf(await readPdf(claimed.objectKey));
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
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error('Configure OPENAI_API_KEY in the worker, then retry extraction.');
    }
    const fields = await extractWithModel({
      apiKey,
      baseURL: process.env.OPENAI_API_URL,
      model,
      prompt,
      fieldKeys: expectedFields.map(({ field }) => field),
      recordResponse: async (response) => {
        await db.extractionAttempt.update({ where: { id: attemptId }, data: { response } });
      },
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
      const previous = await tx.documentVersion.findUnique({
        where: {
          documentId_number: { documentId: claimed.documentId, number: claimed.number - 1 },
        },
        include: { values: { include: { review: true } } },
      });
      const priorFields = new Map(previous?.values.map((field) => [field.field, field]));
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
    console.error('Extraction failed', { versionId, attemptId, error });
    const failure =
      error instanceof Error ? error.message.split('\n')[0].slice(0, 300) : 'Extraction failed.';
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
  }
}

const worker = new Worker<{ versionId: string }>(
  'extraction',
  (job) => extract(job.data.versionId),
  { connection },
);
worker.on('error', (error) => console.error('Worker error', error));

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
  clearInterval(timer);
  await worker.close();
  await queue.close();
  await db.$disconnect();
}
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());
