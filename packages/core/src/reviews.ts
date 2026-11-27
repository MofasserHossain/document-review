export function unchangedEvidence(previous: string | null | undefined, current: string | null) {
  return Boolean(previous && current && previous === current);
}

export function reviewProgress(
  values: readonly { review: { decision: string; carriedFrom: string | null } | null }[],
) {
  const counts = { pending: 0, approved: 0, corrected: 0, carriedOver: 0 };
  for (const { review } of values) {
    if (review?.carriedFrom) {
      counts.carriedOver++;
    } else if (review?.decision === 'APPROVED') {
      counts.approved++;
    } else if (review?.decision === 'CORRECTED') {
      counts.corrected++;
    } else {
      counts.pending++;
    }
  }
  return counts;
}
