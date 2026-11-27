import { publicReview, publicStatus } from '@/lib/api-status';
import { db } from '@review/core/db';
import { baselineVersion, reviewProgress, unchangedEvidence } from '@review/core/reviews';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const selection = new URL(request.url).searchParams.get('version');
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
    return Response.json({ error: 'Document not found.' }, { status: 404 });
  }
  const current = document.versions[0];
  const selected = selection
    ? document.versions.find((version) => version.id === selection)
    : current;
  if (!selected) {
    return Response.json({ error: 'Version not found.' }, { status: 404 });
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
  return Response.json({
    ...document,
    status: publicStatus(current).status,
    versions: document.versions.map(publicStatus),
    currentVersion: current.id === selected.id ? view : publicStatus(current),
    selectedVersion: view,
  });
}
