import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useSelectedVersion } from '@/hooks/use-selected-version';
import { request } from '@/lib/http';
import { detailInProgress, pollWhile } from '@/lib/polling';
import type { FieldType } from '@review/core/evidence';

type Progress = { pending: number; approved: number; corrected: number; carriedOver: number };

type Review = {
  decision: string;
  reviewedValue: string | number | null;
  note: string | null;
  carriedFrom: string | null;
};

export type Field = {
  id: string;
  field: string;
  type: FieldType;
  value: string | number | null;
  evidence: string | null;
  gapReason: string | null;
  review: Review | null;
  previous: { value: string | number | null; review: Review | null; versionNumber: number } | null;
};

// GET /api/documents: each document with its latest version.
type DocumentSummary = {
  id: string;
  title: string;
  type: string;
  versions: { number: number; status: string; progress: Progress }[];
};

// GET /api/documents/:id: every version, the current one, and the one selected for review.
type DocumentDetail = {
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
    progress: Progress;
  };
};

export const documentKeys = {
  all: ['documents'] as const,
  list: ['documents', 'list'] as const,
  detailPrefix: (id: string) => ['documents', 'detail', id] as const,
  detail: (id: string, version: string | undefined) =>
    ['documents', 'detail', id, version ?? 'current'] as const,
};

export function useDocuments() {
  return useQuery({
    queryKey: documentKeys.list,
    queryFn: () => request<DocumentSummary[]>('/api/documents?view=review'),
    refetchInterval: pollWhile(),
  });
}

// The document as the review page shows it: the version chosen in the URL, or the current one.
// Every component on the page shares this query. While another version loads, the previous one
// stays on screen.
export function useDocument(id: string) {
  const version = useSelectedVersion();
  return useQuery({
    queryKey: documentKeys.detail(id, version),
    queryFn: () =>
      request<DocumentDetail>(
        version
          ? `/api/documents/${id}?version=${encodeURIComponent(version)}`
          : `/api/documents/${id}`,
      ),
    refetchInterval: pollWhile(detailInProgress),
    placeholderData: keepPreviousData,
  });
}

// Queues a failed current version again. The refetch shows it queued, and polling resumes.
export function useRetryExtraction(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => request(`/api/documents/${id}/retry`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: documentKeys.all }),
  });
}
