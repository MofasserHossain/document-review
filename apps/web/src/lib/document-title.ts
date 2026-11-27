import { cache } from 'react';

import { db } from '@review/core/db';

import { documentParams } from './schemas.ts';

// The review page's heading and tab title, read once per request. A malformed or unknown ID has no
// title, so the page shows its 404.
export const documentTitle = cache(async (id: string) => {
  const parsed = documentParams.safeParse({ id });
  if (!parsed.success) {
    return null;
  }
  const document = await db.document.findUnique({
    where: { id: parsed.data.id },
    select: { title: true },
  });
  return document?.title ?? null;
});
