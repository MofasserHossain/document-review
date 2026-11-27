export type FieldType = 'string' | 'date' | 'money' | 'number' | 'percent';
export type FieldDefinition = { field: string; type: FieldType };

function validValue(value: unknown, type: FieldType): value is string | number {
  if (type === 'number' || type === 'percent') {
    return typeof value === 'number' && Number.isFinite(value);
  }
  if (typeof value !== 'string' || !value.trim()) {
    return false;
  }
  if (type === 'money') {
    return /^-?\d+(\.\d+)?$/.test(value);
  }
  if (type === 'date') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }
    const date = new Date(value);
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  }
  return true;
}

const escapePattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Models reproduce words exactly but often rewrite PDF whitespace, for example by joining a
// wrapped line with a space. Every other character must match. A whitespace run without a form
// feed can't cross a page break. Returns the exact passage from the source text.
export function locateEvidence(text: string, quote: string) {
  const parts = quote.trim().split(/(\s+)/);
  if (!parts[0]) {
    return null;
  }
  const pattern = parts
    .map((part, index) =>
      index % 2 === 0
        ? escapePattern(part)
        : part.includes('\f')
          ? String.raw`[^\S\f]*\f\s*`
          : String.raw`[^\S\f]+`,
    )
    .join('');
  return new RegExp(pattern).exec(text)?.[0] ?? null;
}

export function validateFields(
  definitions: readonly FieldDefinition[],
  rows: unknown[],
  text: string,
) {
  return definitions.map(({ field, type }) => {
    const matches = rows.filter(
      (row): row is Record<string, unknown> =>
        typeof row === 'object' && row !== null && 'field' in row && row.field === field,
    );
    const row = matches[0];
    const gap = (gapReason: string) => ({ field, value: null, evidence: null, gapReason });
    if (!row) {
      return gap('The model did not return this field.');
    }
    if (matches.length > 1) {
      return gap('The model returned multiple results for this field.');
    }
    if (row.value === null) {
      return gap(
        typeof row.gapReason === 'string' && row.gapReason.trim()
          ? row.gapReason
          : 'Field not found.',
      );
    }
    // Models sometimes return a money amount as a JSON number; its decimal string is the same amount.
    const value =
      type === 'money' && typeof row.value === 'number' && Number.isFinite(row.value)
        ? String(row.value)
        : row.value;
    if (!validValue(value, type)) {
      return gap('The returned value has an invalid format.');
    }
    const evidence = typeof row.evidence === 'string' ? locateEvidence(text, row.evidence) : null;
    if (!evidence) {
      return gap('The source quote does not occur verbatim in the PDF text.');
    }
    return { field, value, evidence, gapReason: null };
  });
}
