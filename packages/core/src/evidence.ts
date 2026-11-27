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
    if (!validValue(row.value, type)) {
      return gap('The returned value has an invalid format.');
    }
    if (typeof row.evidence !== 'string' || !row.evidence.trim() || !text.includes(row.evidence)) {
      return gap('The source quote does not occur verbatim in the PDF text.');
    }
    return { field, value: row.value, evidence: row.evidence, gapReason: null };
  });
}
