import { ApiError, parseInput, respond } from '@/lib/api-route';
import { requireExtractionConfig } from '@/lib/extraction-config';
import { documentParams } from '@/lib/schemas';
import { db } from '@review/core/db';

export function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { id } = parseInput(documentParams, await params);
    requireExtractionConfig();
    const queued = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${id} FOR UPDATE`;
      const latest = await tx.documentVersion.findFirst({
        where: { documentId: id },
        orderBy: { number: 'desc' },
      });
      if (!latest || latest.status !== 'FAILED') {
        return false;
      }
      return Boolean(
        (
          await tx.documentVersion.updateMany({
            where: { id: latest.id, status: 'FAILED' },
            data: { status: 'QUEUED', failure: null },
          })
        ).count,
      );
    });
    if (!queued) {
      throw new ApiError(409, 'Only a failed current version can be retried.');
    }
    return { status: 'queued' };
  }, 202);
}
