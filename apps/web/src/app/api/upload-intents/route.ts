import { parseInput, readJson, readQuery, respond } from '@/lib/api-route';
import { publicStatus } from '@/lib/api-status';
import { uploadIntentBody, uploadListQuery } from '@/lib/schemas';
import { createIntent } from '@/lib/uploads';
import { db } from '@review/core/db';

// Uploads still in progress or failed and not yet dismissed. Completed uploads appear as versions.
export function GET(request: Request) {
  return respond(async () => {
    const { documentId } = parseInput(uploadListQuery, readQuery(request));
    const uploads = await db.uploadDocument.findMany({
      where: {
        targetId: documentId ?? null,
        status: { in: ['UPLOADING', 'FAILED'] },
        dismissedAt: null,
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        targetId: true,
        type: true,
        filename: true,
        size: true,
        status: true,
        failure: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    return uploads.map(publicStatus);
  });
}

export function POST(request: Request) {
  return respond(
    async () => createIntent(parseInput(uploadIntentBody, await readJson(request))),
    201,
  );
}
