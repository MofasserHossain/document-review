import type { Queue } from 'bullmq';

import { db } from '@review/core/db';
import { deleteObject } from '@review/core/storage';

import { reclaimExpiredAttempts } from './extraction/attempt-store.ts';

// A finalize that started just before expiry gets this long before the sweep fails its upload.
const uploadExpiryGraceMs = 30_000;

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

export function startQueueReconciliation(queue: Queue<{ versionId: string }>) {
  let reconciling = false;
  async function reconcile() {
    if (reconciling) {
      return;
    }
    reconciling = true;
    try {
      await reclaimExpiredAttempts();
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

  return () => clearInterval(timer);
}
