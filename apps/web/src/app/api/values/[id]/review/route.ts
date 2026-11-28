import { ApiError, parseInput, readJson, respond } from '@/lib/api-route';
import { publicReview } from '@/lib/api-status';
import { fieldTypeOf } from '@/lib/field-types';
import { correctionFormSchema, fieldParams, reviewBody } from '@/lib/schemas';
import { db, Prisma } from '@review/core/db';

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { id } = parseInput(fieldParams, await params);
    const body = parseInput(reviewBody, await readJson(request));
    const field = await db.extractedField.findUnique({
      where: { id },
      include: {
        version: {
          select: { documentId: true, number: true, document: { select: { type: true } } },
        },
      },
    });
    if (!field) {
      throw new ApiError(404, 'Field not found.');
    }
    return db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${field.version.documentId} FOR UPDATE`;
      // A newer version owns the review work; earlier reviews stay as the history it carried from.
      const newer = await tx.documentVersion.findFirst({
        where: { documentId: field.version.documentId, number: { gt: field.version.number } },
        orderBy: { number: 'desc' },
        select: { number: true },
      });
      if (newer) {
        throw new ApiError(
          409,
          `Version ${field.version.number} has been superseded by version ${newer.number}. Review the current version.`,
        );
      }
      if (body.decision === 'approve' && field.value === null) {
        throw new ApiError(400, 'Enter a correction for a missing field.');
      }
      // A correction is stored in the same form as an extracted value of the field's type.
      const reviewedValue =
        body.decision === 'approve'
          ? (field.value ?? Prisma.DbNull)
          : parseInput(
              correctionFormSchema(fieldTypeOf(field.version.document.type, field.field)),
              {
                value: body.value,
              },
            ).value;
      const data: Omit<Prisma.FieldReviewUncheckedCreateInput, 'fieldValueId'> = {
        decision: body.decision === 'approve' ? 'APPROVED' : 'CORRECTED',
        reviewedValue,
        note: body.note,
        carriedFrom: null,
      };
      return publicReview(
        await tx.fieldReview.upsert({
          where: { fieldValueId: id },
          create: { fieldValueId: id, ...data },
          update: data,
        }),
      );
    });
  });
}
