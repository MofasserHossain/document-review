import { ApiError, parseInput, respond } from '@/lib/api-route';
import { uploadParams } from '@/lib/schemas';
import { failUpload } from '@/lib/uploads';
import { db } from '@review/core/db';

// Hides a failed upload from the upload cards. The record and its failure reason are kept.
export function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { id } = parseInput(uploadParams, await params);
    // An upload whose transfer was abandoned without a report is failed when it is dismissed.
    await failUpload(id, 'Dismissed before the upload finished.');
    const dismissed = await db.uploadDocument.updateMany({
      where: { id, status: 'FAILED' },
      data: { dismissedAt: new Date() },
    });
    if (!dismissed.count) {
      const upload = await db.uploadDocument.findUnique({ where: { id }, select: { id: true } });
      throw upload
        ? new ApiError(409, 'Only a failed upload can be dismissed.')
        : new ApiError(404, 'Upload not found.');
    }
    return { status: 'dismissed' };
  });
}
