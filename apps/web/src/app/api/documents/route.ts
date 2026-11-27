import { parseInput, readQuery, respond } from '@/lib/api-route';
import { publicStatus } from '@/lib/api-status';
import { documentListQuery } from '@/lib/schemas';
import { acceptUpload } from '@/lib/uploads';
import { db } from '@review/core/db';
import { reviewProgress } from '@review/core/reviews';

export function GET(request: Request) {
  return respond(async () => {
    const { view } = parseInput(documentListQuery, readQuery(request));
    const documents = await db.document.findMany({
      // The upload area owns newly uploaded documents until their first extraction settles.
      where:
        view === 'review'
          ? {
              versions: {
                none: {
                  number: 1,
                  uploadIntentId: { not: null },
                  status: { in: ['QUEUED', 'EXTRACTING'] },
                },
              },
            }
          : undefined,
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
