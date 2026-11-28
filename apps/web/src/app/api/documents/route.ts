import { parseInput, readQuery, respond } from '@/lib/api-route';
import { publicStatus } from '@/lib/api-status';
import { withCursorPagination } from '@/lib/cursor-pagination';
import { documentListQuery } from '@/lib/schemas';
import { acceptUpload } from '@/lib/uploads';
import { db } from '@review/core/db';
import { reviewProgress } from '@review/core/reviews';

export function GET(request: Request) {
  return respond(async () => {
    const { limit, cursor, lowerCursor, upperCursor } = parseInput(
      documentListQuery,
      readQuery(request),
    );
    const { items, nextCursor, prevCursor } = await withCursorPagination(
      { limit, lowerCursor: lowerCursor ?? cursor, upperCursor },
      (page) =>
        db.document.findMany({
          ...page,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            title: true,
            type: true,
            versions: {
              orderBy: { number: 'desc' },
              take: 1,
              select: {
                id: true,
                number: true,
                status: true,
                values: { select: { review: { select: { decision: true, carriedFrom: true } } } },
              },
            },
          },
        }),
    );
    return {
      documents: items.map(({ versions, ...document }) => ({
        ...document,
        versions: versions.map(({ values, ...version }) => ({
          ...publicStatus(version),
          progress: reviewProgress(values),
        })),
      })),
      nextCursor,
      prevCursor,
    };
  });
}

export function POST(request: Request) {
  return respond(() => acceptUpload(request), 202);
}
