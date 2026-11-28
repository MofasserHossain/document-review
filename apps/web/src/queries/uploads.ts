import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { request } from '@/lib/http';
import type { DocumentType } from '@/lib/schemas';
import { documentKeys, type ProcessingDocument } from '@/queries/documents';

export function useExtractionConfig() {
  return useQuery({
    queryKey: ['extraction-config'],
    queryFn: () => request<{ error: string | null }>('/api/extraction-config'),
  });
}

type AcceptedUpload = {
  id: string;
  currentVersion: { number: number; status: string };
};

export function useUploadPdf(documentId?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ file, type }: { file: File; type: DocumentType }) => {
      const form = new FormData();
      form.set('file', file);
      if (!documentId) {
        form.set('type', type);
      }
      return request<AcceptedUpload>(
        documentId ? `/api/documents/${documentId}/versions` : '/api/documents',
        form,
      );
    },
    onSuccess: async ({ id, currentVersion }, { file }) => {
      if (documentId) {
        await queryClient.invalidateQueries({ queryKey: documentKeys.all });
        return;
      }

      // Display the accepted version before a list refresh can skip its initial status.
      const queryKey = documentKeys.processing;
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<ProcessingDocument[]>(queryKey, (documents = []) => [
        { id, title: file.name.trim() || 'upload.pdf', ...currentVersion },
        ...documents.filter((document) => document.id !== id),
      ]);
    },
  });
}
