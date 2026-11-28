import type { Queue } from 'bullmq';

import { db } from '@review/core/db';

import { reclaimExpiredAttempts } from './extraction/attempt-store.ts';

export function startQueueReconciliation(queue: Queue<{ versionId: string }>) {
  let reconciling = false;
  async function reconcile() {
    if (reconciling) {
      return;
    }
    reconciling = true;
    try {
      await reclaimExpiredAttempts();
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
