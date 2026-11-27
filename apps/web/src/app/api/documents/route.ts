import { publicVersion } from '@/lib/api-status';
import { acceptUpload, uploadResponse } from '@/lib/uploads';
import { db } from '@review/core/db';
import { reviewProgress } from '@review/core/reviews';

export async function GET() {
  const documents = await db.document.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      versions: {
        take: 1,
        orderBy: { number: 'desc' },
        select: {
          id: true,
          number: true,
          status: true,
          values: { select: { review: { select: { decision: true, carriedFrom: true } } } },
        },
      },
    },
  });
  return Response.json(
    documents.map((document) => ({
      ...document,
      versions: document.versions.map(({ values, ...version }) => ({
        ...publicVersion(version),
        progress: reviewProgress(values),
      })),
    })),
  );
}

export function POST(request: Request) {
  return uploadResponse(() => acceptUpload(request), 202);
}
