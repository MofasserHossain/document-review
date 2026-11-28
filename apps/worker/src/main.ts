import { db } from '@review/core/db';

import { createExtractionProcessor } from './extraction/processor.ts';
import { startQueueWorker } from './queue-worker.ts';
import { startQueueReconciliation } from './reconcile-queue.ts';
import { startUploadMaintenance } from './upload-maintenance.ts';

const apiKey = process.env.OPENAI_API_KEY ?? '';
if (!apiKey) {
  console.error(
    'OpenAI configuration is missing. Set OPENAI_API_KEY in .env, then run docker compose up -d web worker.',
  );
  process.exit(0);
}

const model = process.env.OPENAI_MODEL ?? 'gpt-5.4-mini';
const processor = await createExtractionProcessor(apiKey, model);
const extraction = startQueueWorker<{ versionId: string }>({
  name: 'extraction',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  processJob: (job) => processor.extract(job.data.versionId),
});

const stopReconciliation = startQueueReconciliation(extraction.queue);

const stopUploadMaintenance = startUploadMaintenance();

async function shutdown() {
  stopUploadMaintenance();
  stopReconciliation();
  processor.stop();
  await extraction.close();
  await db.$disconnect();
}
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());
