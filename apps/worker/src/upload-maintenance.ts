import { db } from '@review/core/db';
import { getStorage } from '@review/core/storage';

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
      await getStorage()
        .deleteObject(upload.stagingKey)
        .catch((error) => console.error('Staging cleanup failed', error));
    }
  }
}

// Finalization expires within minutes. Only sweep objects older than the longest acceptance window.
export async function removeOrphanedPdfs(before = new Date(Date.now() - 86_400_000)) {
  for await (const keys of getStorage().oldPdfObjectPages(before)) {
    const referenced = await db.documentVersion.findMany({
      where: { objectKey: { in: keys } },
      select: { objectKey: true },
    });
    const retained = new Set(referenced.map(({ objectKey }) => objectKey));
    for (const key of keys) {
      if (!retained.has(key)) {
        await getStorage()
          .deleteObject(key)
          .catch((error) => console.error('Orphan PDF cleanup failed', error));
      }
    }
  }
}

export function startUploadMaintenance() {
  let expiryRunning = false;
  let orphanSweepRunning = false;

  async function expireUploads() {
    if (expiryRunning) {
      return;
    }
    expiryRunning = true;
    try {
      await failExpiredUploads();
    } catch (error) {
      console.error('Upload expiry failed', error);
    } finally {
      expiryRunning = false;
    }
  }

  async function sweepOrphans() {
    if (orphanSweepRunning) {
      return;
    }
    orphanSweepRunning = true;
    try {
      await removeOrphanedPdfs();
    } catch (error) {
      console.error('Orphan PDF sweep failed', error);
    } finally {
      orphanSweepRunning = false;
    }
  }

  const expiryTimer = setInterval(() => void expireUploads(), 2000);
  const orphanTimer = setInterval(() => void sweepOrphans(), 3_600_000);
  void expireUploads();
  void sweepOrphans();

  return () => {
    clearInterval(expiryTimer);
    clearInterval(orphanTimer);
  };
}
