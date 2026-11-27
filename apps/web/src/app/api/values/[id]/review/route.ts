import { publicReview } from '@/lib/api-status';
import { uploadResponse, UploadError } from '@/lib/uploads';
import { db, Prisma } from '@review/core/db';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return uploadResponse(async () => {
    const body: unknown = await request.json();
    if (
      !body ||
      typeof body !== 'object' ||
      !('decision' in body) ||
      (body.decision !== 'approve' && body.decision !== 'correct')
    ) {
      throw new UploadError(400, 'Choose approve or correct.');
    }
    const correction = 'value' in body ? body.value : undefined;
    if (
      body.decision === 'correct' &&
      (typeof correction !== 'string' || !correction.trim() || correction.length > 2000)
    ) {
      throw new UploadError(400, 'Provide a correction of up to 2,000 characters.');
    }
    const note = 'note' in body && typeof body.note === 'string' ? body.note.trim() : null;
    if (note && note.length > 2000) {
      throw new UploadError(400, 'The note is too long.');
    }
    const field = await db.extractedField.findUnique({
      where: { id },
      include: { version: { select: { documentId: true, number: true } } },
    });
    if (!field) {
      throw new UploadError(404, 'Field not found.');
    }
    // A newer version owns the review work; earlier reviews stay as the history it carried from.
    const newer = await db.documentVersion.findFirst({
      where: { documentId: field.version.documentId, number: { gt: field.version.number } },
      orderBy: { number: 'desc' },
      select: { number: true },
    });
    if (newer) {
      throw new UploadError(
        409,
        `Version ${field.version.number} has been superseded by version ${newer.number}. Review the current version.`,
      );
    }
    if (body.decision === 'approve' && field.value === null) {
      throw new UploadError(400, 'Enter a correction for a missing field.');
    }
    const reviewedValue =
      body.decision === 'approve'
        ? (field.value ?? Prisma.DbNull)
        : typeof correction === 'string'
          ? correction.trim()
          : Prisma.DbNull;
    const data: Omit<Prisma.FieldReviewUncheckedCreateInput, 'fieldValueId'> = {
      decision: body.decision === 'approve' ? 'APPROVED' : 'CORRECTED',
      reviewedValue,
      note,
      carriedFrom: null,
    };
    return publicReview(
      await db.fieldReview.upsert({
        where: { fieldValueId: id },
        create: { fieldValueId: id, ...data },
        update: data,
      }),
    );
  }, 200);
}
