import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { db } from '@review/core/db';
import { validateFields } from '@review/core/evidence';
import { getStorage } from '@review/core/storage';

import {
  claimVersion,
  failExtraction,
  publishExtraction,
  releaseAttempt,
  renewLease,
} from './attempt-store.ts';
import { extractWithModel } from './model.ts';
import { parsePdf } from './parse-pdf.ts';
import { buildExtractionPrompt } from './prompt.ts';
import { extractionDefinitionsSchema, extractionRequestSchema } from './schema.ts';

const leaseRenewalMs = 10_000;
const attemptLimitMs = 180_000;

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

export async function createExtractionProcessor(apiKey: string, model: string) {
  // Built once at startup, so a storage misconfiguration stops the worker before it claims work.
  const storage = getStorage();
  const definitions = extractionDefinitionsSchema.parse(
    JSON.parse(
      await readFile(new URL('../../../../fixtures/expected-fields.json', import.meta.url), 'utf8'),
    ),
  );
  const activeAttempts = new Map<string, AbortController>();
  let stopping = false;

  async function extract(versionId: string) {
    if (stopping) {
      return;
    }
    const attemptId = randomUUID();
    const claimed = await claimVersion(versionId, attemptId, model);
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
      const pdf = await storage.readPdf(claimed.objectKey, signal);
      const text = await parsePdf(pdf, signal);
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
      await publishExtraction(claimed, attemptId, text, values);
    } catch (error) {
      if (stopping && controller.signal.aborted) {
        await releaseAttempt(versionId, attemptId);
        return;
      }
      console.error('Extraction failed', { versionId, attemptId, error });
      await failExtraction(versionId, attemptId, failureMessage(error, signal));
    } finally {
      clearInterval(renewal);
      activeAttempts.delete(attemptId);
    }
  }

  function stop() {
    stopping = true;
    for (const controller of activeAttempts.values()) {
      controller.abort(new Error('Worker stopped.'));
    }
  }

  return { extract, stop };
}
