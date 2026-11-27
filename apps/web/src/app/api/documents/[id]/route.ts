import { ApiError, parseInput, readQuery, respond } from '@/lib/api-route';
import { publicReview, publicStatus } from '@/lib/api-status';
import { fieldTypeOf } from '@/lib/field-types';
import { documentParams, versionQuery } from '@/lib/schemas';
import { db } from '@review/core/db';
import { baselineVersion, reviewProgress, unchangedEvidence } from '@review/core/reviews';

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { id } = parseInput(documentParams, await params);
    const { version: selection } = parseInput(versionQuery, readQuery(request));
    const document = await db.document.findUnique({
      where: { id },
      include: {
        versions: {
          orderBy: { number: 'desc' },
          select: { id: true, number: true, status: true },
        },
      },
    });
    if (!document) {
      throw new ApiError(404, 'Document not found.');
    }
    const current = document.versions[0];
    const selected = selection
      ? document.versions.find((version) => version.id === selection)
      : current;
    if (!selected) {
      throw new ApiError(404, 'Version not found.');
    }
    const prior = baselineVersion(document.versions, selected.number);
    const [version, previous] = await Promise.all([
      db.documentVersion.findUniqueOrThrow({
        where: { id: selected.id },
        select: {
          id: true,
          number: true,
          status: true,
          failure: true,
          values: { include: { review: true } },
        },
      }),
      prior
        ? db.extractedField.findMany({ where: { versionId: prior.id }, include: { review: true } })
        : [],
    ]);
    const priorFields = new Map(previous.map((field) => [field.field, field]));
    const values = version.values.map((field) => {
      const priorField = priorFields.get(field.field);
      return {
        ...field,
        // The review form checks a correction against this type.
        type: fieldTypeOf(document.type, field.field),
        review: field.review ? publicReview(field.review) : null,
        previous:
          prior && priorField && !unchangedEvidence(priorField.evidence, field.evidence)
            ? {
                ...priorField,
                versionNumber: prior.number,
                review: priorField.review ? publicReview(priorField.review) : null,
              }
            : null,
      };
    });
    const view = { ...publicStatus(version), values, progress: reviewProgress(version.values) };
    return {
      ...document,
      status: publicStatus(current).status,
      versions: document.versions.map(publicStatus),
      currentVersion: current.id === selected.id ? view : publicStatus(current),
      selectedVersion: view,
    };
  });
}
