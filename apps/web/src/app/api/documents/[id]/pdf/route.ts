import { db } from '@review/core/db';
import { readPdf } from '@review/core/storage';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const versionId = new URL(request.url).searchParams.get('version');
  const version = await db.documentVersion.findFirst({
    where: { documentId: id, id: versionId ?? undefined },
    orderBy: { number: 'desc' },
    select: { objectKey: true },
  });
  if (!version) {
    return Response.json({ error: 'PDF version not found.' }, { status: 404 });
  }
  const bytes = await readPdf(version.objectKey);
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-store',
    },
  });
}
