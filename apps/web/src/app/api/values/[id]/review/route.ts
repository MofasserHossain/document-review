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
    const field = await db.extractedField.findUnique({ where: { id } });
    if (!field) {
      throw new UploadError(404, 'Field not found.');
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
