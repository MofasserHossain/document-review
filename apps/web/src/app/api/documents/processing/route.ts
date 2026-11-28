import { respond } from '@/lib/api-route';
import { db } from '@review/core/db';

export function GET() {
  return respond(
    () => db.$queryRaw<{ id: string; title: string; number: number; status: string }[]>`
    SELECT d.id, d.title, v.number, LOWER(v.status::text) AS status
    FROM "Document" d
    CROSS JOIN LATERAL (
      SELECT number, status FROM "DocumentVersion"
      WHERE "documentId" = d.id ORDER BY number DESC LIMIT 1
    ) v
    WHERE v.status IN ('QUEUED', 'EXTRACTING', 'FAILED')
    ORDER BY d."createdAt" DESC, d.id DESC
  `,
  );
}
