import { locateEvidence } from './evidence.ts';

// One version's result for a field, with that version's parsed text when it is available.
export type FieldEvidence = {
  value: unknown;
  evidence: string | null | undefined;
  text: string | null | undefined;
};

// Layout padding and line wrapping can change between versions while the quoted words stay the same.
const comparableText = (text: string) => text.replace(/\s+/g, ' ').trim();

const decimal = /^-?\d+(\.\d+)?$/;
const numberOf = (value: unknown) =>
  typeof value === 'number'
    ? value
    : typeof value === 'string' && decimal.test(value)
      ? Number(value)
      : null;

// Amounts compare as numbers, so 5230.29 equals 5230.290. Text ignores case and spacing.
function sameValue(previous: unknown, current: unknown) {
  const [previousNumber, currentNumber] = [numberOf(previous), numberOf(current)];
  if (previousNumber !== null || currentNumber !== null) {
    return previousNumber === currentNumber;
  }
  return (
    typeof previous === 'string' &&
    typeof current === 'string' &&
    comparableText(previous).toLowerCase() === comparableText(current).toLowerCase()
  );
}

// A review carries over only when both versions found the same value and the evidence is still in
// both documents. A model may quote an unchanged field with more or less context in each version,
// so two different quotes still count as unchanged when each one occurs in the other version's
// text. When in doubt the field goes back to review: the cost is an extra review, never a trusted
// changed value.
export function unchangedEvidence(previous: FieldEvidence | undefined, current: FieldEvidence) {
  if (!previous?.evidence || !current.evidence || !sameValue(previous.value, current.value)) {
    return false;
  }
  const quote = comparableText(current.evidence);
  if (quote && comparableText(previous.evidence) === quote) {
    return true;
  }
  return Boolean(
    previous.text &&
    current.text &&
    locateEvidence(current.text, previous.evidence) !== null &&
    locateEvidence(previous.text, current.evidence) !== null,
  );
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
