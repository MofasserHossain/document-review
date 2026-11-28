import { ApiError, parseInput, readQuery, respond } from '@/lib/api-route';
import { documentParams, versionQuery } from '@/lib/schemas';
import { db } from '@review/core/db';
import { getStorage } from '@review/core/storage';

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { id } = parseInput(documentParams, await params);
    const { version: versionId } = parseInput(versionQuery, readQuery(request));
    const version = await db.documentVersion.findFirst({
      where: { documentId: id, id: versionId },
      orderBy: { number: 'desc' },
      select: { objectKey: true },
    });
    if (!version) {
      throw new ApiError(404, 'PDF version not found.');
    }
    const bytes = await getStorage().readPdf(version.objectKey);
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, no-store',
      },
    });
  });
}
