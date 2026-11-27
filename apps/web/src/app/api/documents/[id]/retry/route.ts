import { db } from '@review/core/db';

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const queued = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${id} FOR UPDATE`;
    const latest = await tx.documentVersion.findFirst({
      where: { documentId: id },
      orderBy: { number: 'desc' },
    });
    if (!latest || latest.status !== 'FAILED') {
      return false;
    }
    return Boolean(
      (
        await tx.documentVersion.updateMany({
          where: { id: latest.id, status: 'FAILED' },
          data: { status: 'QUEUED', failure: null },
        })
      ).count,
    );
  });
  return queued
    ? Response.json({ status: 'queued' }, { status: 202 })
    : Response.json({ error: 'Only a failed current version can be retried.' }, { status: 409 });
}
