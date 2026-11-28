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
    mutationFn: async ({ file, type, key }: { file: File; type: DocumentType; key: string }) => {
      const intent = await request<
        | { uploadId: string; url: null }
        | { uploadId: string; url: string; method: 'PUT' | 'POST'; headers: Record<string, string> }
      >(
        '/api/upload-intents',
        {
          type: documentId ? undefined : type,
          documentId,
          filename: file.name.trim() || 'upload.pdf',
          size: file.size,
        },
        { 'Idempotency-Key': key },
      );
      if (intent.url !== null) {
        const response = await fetch(intent.url, {
          method: intent.method,
          headers: intent.headers,
          body: file,
        });
        if (!response.ok) {
          throw new Error(`PDF upload to storage failed (HTTP ${response.status}). Try again.`);
        }
      }
      return request<AcceptedUpload>(
        documentId ? `/api/documents/${documentId}/versions` : '/api/documents',
        { uploadId: intent.uploadId },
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
