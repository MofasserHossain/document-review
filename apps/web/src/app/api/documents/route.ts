import { respond } from '@/lib/api-route';
import { publicStatus } from '@/lib/api-status';
import { acceptUpload } from '@/lib/uploads';
import { db } from '@review/core/db';
import { reviewProgress } from '@review/core/reviews';

// No input to validate, but `respond` still gives a failure the API's JSON error shape.
export function GET() {
  return respond(async () => {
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
    return documents.map((document) => ({
      ...document,
      versions: document.versions.map(({ values, ...version }) => ({
        ...publicStatus(version),
        progress: reviewProgress(values),
      })),
    }));
  });
}

export function POST(request: Request) {
  return respond(() => acceptUpload(request), 202);
}
