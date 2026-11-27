export function publicVersion<T extends { status: string }>(version: T) {
  return { ...version, status: version.status.toLowerCase() };
}

export function publicReview<T extends { decision: string }>(review: T) {
  return { ...review, decision: review.decision.toLowerCase() };
}
