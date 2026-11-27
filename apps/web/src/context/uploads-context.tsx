'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { createContext, use, useCallback, useMemo, type ReactNode } from 'react';

import { selectVersion } from '@/hooks/use-selected-version';
import { useUploads, type LocalUpload } from '@/hooks/use-uploads';
import type { DocumentType } from '@/lib/schemas';
import { documentKeys } from '@/queries/documents';
import { uploadIntentKeys } from '@/queries/upload-intents';

type Uploads = {
  // The review page's document, whose uploads are revisions. The document list has none.
  documentId?: string;
  uploads: LocalUpload[];
  start: (file: File, type: DocumentType) => Promise<void>;
  forget: (key: string) => void;
};

const UploadsContext = createContext<Uploads | null>(null);

// Holds this window's uploads for every page, so an upload keeps going while the reviewer moves
// between pages. The root layout renders it, and it reads the review page's document from the
// route. An accepted upload refreshes its upload list. An accepted revision of
// the document on screen becomes the version shown.
export function UploadsProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const documentId = useParams<{ id?: string }>().id;
  const {
    uploads,
    start: startUpload,
    forget,
  } = useUploads({
    onAccepted: async (upload, uploadId, targetId) => {
      if (upload.id === documentId) {
        selectVersion(undefined);
      }
      const queryKey = uploadIntentKeys.list(targetId);
      await queryClient.invalidateQueries({ queryKey, refetchType: 'all' });
      if (targetId) {
        await queryClient.invalidateQueries({ queryKey: documentKeys.detailPrefix(targetId) });
      } else {
        const pending = queryClient.getQueryData<{ id: string }[]>(queryKey);
        // A fast extraction may have finished before any upload poll saw it.
        if (pending && !pending.some((item) => item.id === uploadId)) {
          await queryClient.invalidateQueries({ queryKey: documentKeys.list });
        }
      }
    },
  });
  const start = useCallback(
    (file: File, type: DocumentType) => startUpload(file, type, documentId),
    [startUpload, documentId],
  );
  const value = useMemo(
    () => ({ documentId, uploads, start, forget }),
    [documentId, uploads, start, forget],
  );
  return <UploadsContext value={value}>{children}</UploadsContext>;
}

export function useUploadsContext() {
  const uploads = use(UploadsContext);
  if (!uploads) {
    throw new Error('Upload components must render inside UploadsProvider.');
  }
  return uploads;
}
