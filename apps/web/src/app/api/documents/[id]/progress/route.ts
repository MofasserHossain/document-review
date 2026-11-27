import { ApiError, parseInput, respond } from '@/lib/api-route';
import { documentParams } from '@/lib/schemas';
import { db } from '@review/core/db';
import { reviewProgress } from '@review/core/reviews';

export function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { id } = parseInput(documentParams, await params);
    const version = await db.documentVersion.findFirst({
      where: { documentId: id },
      orderBy: { number: 'desc' },
      select: {
        values: { select: { review: { select: { decision: true, carriedFrom: true } } } },
      },
    });
    if (!version) {
      throw new ApiError(404, 'Document not found.');
    }
    return reviewProgress(version.values);
  });
}
