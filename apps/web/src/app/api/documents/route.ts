import { parseInput, readQuery, respond } from '@/lib/api-route';
import { documentListQuery } from '@/lib/schemas';
import { acceptUpload } from '@/lib/uploads';
import { db, Prisma } from '@review/core/db';

type ExtractedDocument = {
  id: string;
  title: string;
  type: string;
  versionId: string;
  number: number;
  pending: number;
  approved: number;
  corrected: number;
  carriedOver: number;
};

export function GET(request: Request) {
  return respond(async () => {
    const { limit, cursor } = parseInput(documentListQuery, readQuery(request));
    const boundary = cursor
      ? Prisma.sql`AND (d."createdAt", d.id) < (
          SELECT "createdAt", id FROM "Document" WHERE id = ${cursor}
        )`
      : Prisma.empty;
    const documents = await db.$queryRaw<ExtractedDocument[]>`
      WITH page AS (
        SELECT d.id, d.title, d.type, d."createdAt", v.id AS "versionId", v.number
        FROM "Document" d
        CROSS JOIN LATERAL (
          SELECT id, number, status FROM "DocumentVersion"
          WHERE "documentId" = d.id ORDER BY number DESC LIMIT 1
        ) v
        WHERE v.status = 'EXTRACTED' ${boundary}
        ORDER BY d."createdAt" DESC, d.id DESC
        LIMIT ${limit + 1}
      )
      SELECT p.id, p.title, p.type, p."versionId", p.number, counts.*
      FROM page p
      CROSS JOIN LATERAL (
        SELECT
          COUNT(*) FILTER (WHERE r.id IS NULL)::int AS pending,
          COUNT(*) FILTER (WHERE r."carriedFrom" IS NULL AND r.decision = 'APPROVED')::int AS approved,
          COUNT(*) FILTER (WHERE r."carriedFrom" IS NULL AND r.decision = 'CORRECTED')::int AS corrected,
          COUNT(*) FILTER (WHERE r."carriedFrom" IS NOT NULL)::int AS "carriedOver"
        FROM "ExtractedField" f
        LEFT JOIN "FieldReview" r ON r."fieldValueId" = f.id
        WHERE f."versionId" = p."versionId"
      ) counts
      ORDER BY p."createdAt" DESC, p.id DESC
    `;
    return {
      documents: documents
        .slice(0, limit)
        .map(({ id, title, type, versionId, number, ...progress }) => ({
          id,
          title,
          type,
          versions: [{ id: versionId, number, status: 'extracted', progress }],
        })),
      nextCursor: documents.length > limit ? documents[limit - 1].id : null,
    };
  });
}

export function POST(request: Request) {
  return respond(() => acceptUpload(request), 202);
}
