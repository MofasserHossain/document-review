import { db } from '@review/core/db';
import { reviewProgress } from '@review/core/reviews';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const version = await db.documentVersion.findFirst({
    where: { documentId: id },
    orderBy: { number: 'desc' },
    select: { values: { select: { review: { select: { decision: true, carriedFrom: true } } } } },
  });
  if (!version) {
    return Response.json({ error: 'Document not found.' }, { status: 404 });
  }
  return Response.json(reviewProgress(version.values));
}
