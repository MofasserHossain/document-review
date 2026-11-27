import { publicStatus } from '@/lib/api-status';
import { createIntent, uploadResponse } from '@/lib/uploads';
import { db } from '@review/core/db';

// Uploads still in progress or failed and not yet dismissed. Completed uploads appear as versions.
export async function GET(request: Request) {
  const documentId = new URL(request.url).searchParams.get('documentId');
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
  return Response.json(uploads.map(publicStatus));
}

export function POST(request: Request) {
  return uploadResponse(async () => {
    const input = await request.json();
    return createIntent(
      input?.type,
      input?.filename,
      typeof input?.documentId === 'string' ? input.documentId : undefined,
      input?.size,
    );
  }, 201);
}
