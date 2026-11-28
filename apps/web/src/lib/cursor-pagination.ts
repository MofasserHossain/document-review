export type PageCursors =
  | { lowerCursor: string; upperCursor?: never }
  | { upperCursor: string; lowerCursor?: never };

type CursorQuery = {
  take: number;
  cursor?: { id: string };
  skip?: number;
};

export async function withCursorPagination<Row extends { id: string }>(
  {
    limit,
    lowerCursor,
    upperCursor,
  }: { limit: number; lowerCursor?: string; upperCursor?: string },
  query: (pagination: CursorQuery) => Promise<Row[]>,
) {
  const cursor = lowerCursor ?? upperCursor;
  const backward = upperCursor !== undefined;
  const rows = await query({
    take: backward ? -(limit + 1) : limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  // Prisma returns the requested sort order even when fetching from the other side of a cursor.
  const items = backward ? rows.slice(-limit) : rows.slice(0, limit);
  const hasExtra = rows.length > limit;
  return {
    items,
    prevCursor: (backward ? hasExtra : Boolean(lowerCursor)) ? (items[0]?.id ?? null) : null,
    nextCursor: backward || hasExtra ? (items.at(-1)?.id ?? null) : null,
  };
}
