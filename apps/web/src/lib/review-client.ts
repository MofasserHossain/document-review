import type { FieldType } from '@review/core/evidence';

export type Document = {
  id: string;
  title: string;
  type: string;
  versions: { number: number; status: string; progress: { pending: number } }[];
};
type Review = {
  decision: string;
  reviewedValue: string | number | null;
  note: string | null;
  carriedFrom: string | null;
};
type Field = {
  id: string;
  field: string;
  type: FieldType;
  value: string | number | null;
  evidence: string | null;
  gapReason: string | null;
  review: Review | null;
  previous: { value: string | number | null; review: Review | null; versionNumber: number } | null;
};
export type Detail = {
  title: string;
  status: string;
  versions: { id: string; number: number; status: string }[];
  currentVersion: { id: string; number: number; status: string };
  selectedVersion: {
    id: string;
    number: number;
    status: string;
    failure: string | null;
    values: Field[];
    progress: { pending: number; approved: number; corrected: number; carriedOver: number };
  };
};

export async function request<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(
    url,
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error ?? 'Request failed.');
  }
  return data;
}

export function isExtracting(status: string | undefined) {
  return status === 'queued' || status === 'extracting';
}

export function documentTypeLabel(type: string) {
  if (type === 'market_report') {
    return 'Market report';
  }
  return type.charAt(0).toUpperCase() + type.slice(1);
}

export const inputClass = 'min-w-0 rounded-md border bg-white px-3 py-2 text-sm';
