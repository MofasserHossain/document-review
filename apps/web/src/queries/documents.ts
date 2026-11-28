import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useSelectedVersion } from '@/hooks/use-selected-version';
import type { PageCursors } from '@/lib/cursor-pagination';
import { request } from '@/lib/http';
import { detailInProgress, isExtracting, pollWhile } from '@/lib/polling';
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
  processing: ['documents', 'processing'] as const,
  detailPrefix: (id: string) => ['documents', 'detail', id] as const,
  detail: (id: string, version: string | undefined) =>
    ['documents', 'detail', id, version ?? 'current'] as const,
};

export type ProcessingDocument = { id: string; title: string; number: number; status: string };

export function useDocuments(cursors?: PageCursors) {
  const query = new URLSearchParams();
  if (cursors?.lowerCursor) {
    query.set('lowerCursor', cursors.lowerCursor);
  }
  if (cursors?.upperCursor) {
    query.set('upperCursor', cursors.upperCursor);
  }
  const search = query.toString();
  return useQuery({
    queryKey: [...documentKeys.list, search],
    queryFn: () =>
      request<{
        documents: DocumentSummary[];
        nextCursor: string | null;
        prevCursor: string | null;
      }>(search ? `/api/documents?${search}` : '/api/documents'),
    placeholderData: keepPreviousData,
  });
}

export function useProcessingDocuments() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: documentKeys.processing,
    queryFn: async () => {
      const documents = await request<ProcessingDocument[]>('/api/documents/processing');
      const active = queryClient.getQueryData<ProcessingDocument[]>(documentKeys.processing) ?? [];
      if (
        active.some(
          (item) =>
            isExtracting(item.status) &&
            !documents.some(
              (next) =>
                next.id === item.id && next.number === item.number && isExtracting(next.status),
            ),
        )
      ) {
        void queryClient.invalidateQueries({ queryKey: documentKeys.list });
      }
      return documents;
    },
    refetchInterval: pollWhile(
      (documents: ProcessingDocument[]) => documents.some(({ status }) => isExtracting(status)),
      2000,
    ),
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
