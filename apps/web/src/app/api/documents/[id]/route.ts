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
    const [{ parsedText, ...version }, previous] = await Promise.all([
      db.documentVersion.findUniqueOrThrow({
        where: { id: selected.id },
        select: {
          id: true,
          number: true,
          status: true,
          failure: true,
          // Read only to compare evidence with the previous version. The response leaves it out.
          parsedText: true,
          values: { include: { review: true } },
        },
      }),
      prior
        ? db.documentVersion.findUniqueOrThrow({
            where: { id: prior.id },
            select: { parsedText: true, values: { include: { review: true } } },
          })
        : null,
    ]);
    const priorFields = new Map((previous?.values ?? []).map((field) => [field.field, field]));
    const values = version.values.map((field) => {
      const priorField = priorFields.get(field.field);
      return {
        ...field,
        // The review form checks a correction against this type.
        type: fieldTypeOf(document.type, field.field),
        review: field.review ? publicReview(field.review) : null,
        // The same rule the worker used to decide carry-over, so only changed fields show this.
        previous:
          prior &&
          priorField &&
          !unchangedEvidence(
            { value: priorField.value, evidence: priorField.evidence, text: previous?.parsedText },
            { value: field.value, evidence: field.evidence, text: parsedText },
          )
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
