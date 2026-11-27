import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { request } from '@/lib/http';
import { pollWhile, uploadFinished, uploadsInProgress } from '@/lib/polling';
import { documentKeys } from '@/queries/documents';

// GET /api/upload-intents: active uploads and extractions, plus undismissed transfer failures.
export type UploadIntent = {
  id: string;
  filename: string;
  status: string;
  failure: string | null;
  documentId: string | null;
};

export const uploadIntentKeys = {
  list: (documentId: string | undefined) => ['upload-intents', documentId ?? 'new'] as const,
};

export function useExtractionConfig() {
  return useQuery({
    queryKey: ['extraction-config'],
    queryFn: () => request<{ error: string | null }>('/api/extraction-config'),
  });
}

// Refetch documents when an observed upload leaves the active list after extraction.
export function useUploadIntents(documentId?: string) {
  const queryClient = useQueryClient();
  const queryKey = uploadIntentKeys.list(documentId);
  return useQuery({
    queryKey,
    queryFn: async () => {
      const before = queryClient.getQueryData<UploadIntent[]>(queryKey);
      const uploads = await request<UploadIntent[]>(
        documentId
          ? `/api/upload-intents?documentId=${encodeURIComponent(documentId)}`
          : '/api/upload-intents',
      );
      if (uploadFinished(before, uploads)) {
        void queryClient.invalidateQueries({
          queryKey: documentId ? documentKeys.detailPrefix(documentId) : documentKeys.list,
        });
      }
      return uploads;
    },
    refetchInterval: pollWhile(uploadsInProgress, 4000),
  });
}

// Hides a failed upload's card. The server keeps the record and its reason.
export function useDismissUpload(documentId?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (uploadId: string) => request(`/api/upload-intents/${uploadId}/dismiss`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: uploadIntentKeys.list(documentId) }),
  });
}
