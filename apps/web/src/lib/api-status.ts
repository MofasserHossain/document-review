export function publicStatus<T extends { status: string }>(version: T) {
  return { ...version, status: version.status.toLowerCase() };
}

// An upload creates or extends a document, so the response is keyed by the document.
export function publicUpload(version: {
  id: string;
  documentId: string;
  number: number;
  status: string;
}) {
  const status = version.status.toLowerCase();
  return {
    id: version.documentId,
    status,
    currentVersion: { id: version.id, number: version.number, status },
  };
}

export function publicReview<T extends { decision: string }>(review: T) {
  return { ...review, decision: review.decision.toLowerCase() };
}
