// Layout padding and line wrapping can change between versions while the quoted words stay the same.
const comparableQuote = (quote: string) => quote.replace(/\s+/g, ' ').trim();

export function unchangedEvidence(previous: string | null | undefined, current: string | null) {
  if (!previous || !current) {
    return false;
  }
  const quote = comparableQuote(current);
  return Boolean(quote) && comparableQuote(previous) === quote;
}

// A failed or unfinished revision has no fields, so it can't be the comparison point.
export function baselineVersion<T extends { number: number; status: string }>(
  versions: readonly T[],
  number: number,
) {
  let baseline: T | undefined;
  for (const version of versions) {
    if (
      version.number < number &&
      version.status.toUpperCase() === 'EXTRACTED' &&
      (!baseline || version.number > baseline.number)
    ) {
      baseline = version;
    }
  }
  return baseline;
}

// Derived from the version's field decisions, so it never disagrees with the progress counts.
export function reviewState(progress: { pending: number }) {
  return progress.pending ? `In review · ${progress.pending} pending` : 'Review complete';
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
