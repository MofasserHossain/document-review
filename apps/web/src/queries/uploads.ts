import { useMutation, useQueryClient } from '@tanstack/react-query';

import { request } from '@/lib/http';
import type { DocumentType } from '@/lib/schemas';
import { documentKeys, type ProcessingDocument } from '@/queries/documents';

type AcceptedUpload = {
  id: string;
  currentVersion: { number: number; status: string };
};

export function useUploadPdf(documentId?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ file, type, key }: { file: File; type: DocumentType; key: string }) => {
      const form = new FormData();
      form.set('file', file);
      if (!documentId) {
        form.set('type', type);
      }
      return request<AcceptedUpload>(
        documentId ? `/api/documents/${documentId}/versions` : '/api/documents',
        form,
        { 'Idempotency-Key': key },
      );
    },
    onSuccess: async ({ id, currentVersion }, { file }) => {
      if (documentId || !['queued', 'extracting'].includes(currentVersion.status)) {
        await queryClient.invalidateQueries({ queryKey: documentKeys.all });
        return;
      }

      // Track the accepted attempt even if it finishes before the first processing response.
      const queryKey = documentKeys.processing;
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<ProcessingDocument[]>(queryKey, (documents = []) => [
        { id, title: file.name.trim() || 'upload.pdf', ...currentVersion },
        ...documents.filter((document) => document.id !== id),
      ]);
      await queryClient.invalidateQueries({ queryKey: documentKeys.list });
    },
  });
}
