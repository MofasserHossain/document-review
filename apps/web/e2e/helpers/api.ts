import { setTimeout } from 'node:timers/promises';

import { expect } from '@playwright/test';

export type Review = {
  decision: string;
  reviewedValue: string | number | null;
  note: string | null;
  carriedFrom: string | null;
};

export type Field = {
  id: string;
  field: string;
  type: string;
  value: string | number | null;
  evidence: string | null;
  gapReason: string | null;
  review: Review | null;
  previous: { value: string | number | null; versionNumber: number; review: Review | null } | null;
};

export type Version = {
  id: string;
  number: number;
  status: string;
  failure: string | null;
  values: Field[];
  progress: { pending: number; approved: number; corrected: number; carriedOver: number };
};

export type DocumentDetail = {
  id: string;
  status: string;
  versions: { id: string; number: number; status: string }[];
  currentVersion: Version;
  selectedVersion: Version;
};

export type Accepted = {
  id: string;
  status: string;
  currentVersion: { id: string; number: number; status: string };
};

export type UploadRecord = { id: string; filename: string; status: string; failure: string | null };

export function baseURL() {
  const url = process.env.E2E_BASE_URL;
  if (!url) {
    throw new Error('E2E_BASE_URL is not set. Run the suite through `pnpm test:e2e`.');
  }
  return url;
}

export async function api<T>(path: string, init?: RequestInit, status = 200): Promise<T> {
  const response = await fetch(new URL(path, baseURL()), {
    ...init,
    signal: AbortSignal.timeout(15_000),
  });
  const body: unknown = await response.json();
  expect(response.status, `${path}: ${JSON.stringify(body)}`).toBe(status);
  return body as T;
}

export function json(body: unknown, headers?: Record<string, string>): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  };
}

// Multipart upload, the API contract's `type + file` form.
export function upload(
  bytes: Uint8Array,
  {
    path = '/documents',
    type = 'invoice',
    status = 202,
    filename = 'test.pdf',
    idempotencyKey,
  }: {
    path?: string;
    type?: string;
    status?: number;
    filename?: string;
    idempotencyKey?: string;
  } = {},
) {
  const body = new FormData();
  body.set('type', type);
  body.set('file', new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), filename);
  return api<Accepted>(
    path,
    {
      method: 'POST',
      body,
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    },
    status,
  );
}

export async function waitFor<T>(
  description: string,
  check: () => Promise<T | false>,
  seconds = 45,
): Promise<T> {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const result = await check();
    if (result) {
      return result;
    }
    await setTimeout(250);
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

export function waitForWeb() {
  return waitFor(
    'the web service',
    async () => {
      try {
        const response = await fetch(new URL('/api/documents', baseURL()), {
          signal: AbortSignal.timeout(2000),
        });
        return response.ok;
      } catch {
        return false;
      }
    },
    180,
  );
}

// Waits for the document's current version to reach a status, failing early on an unexpected failure.
export function settled(documentId: string, status: string, seconds?: number) {
  return waitFor(
    `${documentId} to become ${status}`,
    async () => {
      const { currentVersion } = await api<DocumentDetail>(`/documents/${documentId}`);
      if (currentVersion.status === status) {
        return currentVersion;
      }
      expect(currentVersion.status, currentVersion.failure ?? '').not.toBe('failed');
      return false;
    },
    seconds,
  );
}

export function fieldOf(version: Version, field: string) {
  const found = version.values.find((value) => value.field === field);
  if (!found) {
    throw new Error(`Version ${version.number} has no ${field} field.`);
  }
  return found;
}
