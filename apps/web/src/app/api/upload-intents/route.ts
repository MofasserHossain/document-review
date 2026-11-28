import { parseInput, readJson, readQuery, respond } from '@/lib/api-route';
import { publicStatus } from '@/lib/api-status';
import { uploadIntentBody, uploadListQuery } from '@/lib/schemas';
import { createIntent } from '@/lib/uploads';
import { db } from '@review/core/db';

// The upload area tracks the transfer and its extraction, plus undismissed transfer failures.
export function GET(request: Request) {
  return respond(async () => {
    const { documentId } = parseInput(uploadListQuery, readQuery(request));
    const uploads = await db.uploadDocument.findMany({
      where: {
        targetId: documentId ?? null,
        OR: [
          { status: { in: ['UPLOADING', 'FAILED'] } },
          { status: 'COMPLETED', version: { status: { in: ['QUEUED', 'EXTRACTING'] } } },
        ],
        dismissedAt: null,
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        targetId: true,
        filename: true,
        status: true,
        failure: true,
        version: { select: { status: true, documentId: true } },
      },
    });
    return uploads.map(({ targetId, version, ...upload }) =>
      publicStatus({
        ...upload,
        documentId: version?.documentId ?? targetId,
        status: version?.status ?? upload.status,
      }),
    );
  });
}

export function POST(request: Request) {
  return respond(
    async () => createIntent(parseInput(uploadIntentBody, await readJson(request)), request),
    201,
  );
}
