'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { createContext, use, useCallback, useMemo, type ReactNode } from 'react';

import { selectVersion } from '@/hooks/use-selected-version';
import { useUploads, type LocalUpload } from '@/hooks/use-uploads';
import { isExtracting } from '@/lib/polling';
import type { DocumentType } from '@/lib/schemas';
import { documentKeys } from '@/queries/documents';
import { uploadIntentKeys, type UploadIntent } from '@/queries/upload-intents';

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
    onAccepted: async (upload, { id, filename, targetId }) => {
      if (upload.id === documentId) {
        selectVersion(undefined);
      }
      const queryKey = uploadIntentKeys.list(targetId);
      const status = upload.currentVersion.status;
      if (isExtracting(status)) {
        // Keep the confirmed upload visible if the first status refresh fails.
        await queryClient.cancelQueries({ queryKey });
        queryClient.setQueryData<UploadIntent[]>(queryKey, (pending = []) => [
          { id, filename, status, documentId: upload.id, failure: null },
          ...pending.filter((item) => item.id !== id),
        ]);
      }
      await queryClient.invalidateQueries({ queryKey, refetchType: 'all' });
      if (targetId) {
        await queryClient.invalidateQueries({ queryKey: documentKeys.detailPrefix(targetId) });
      } else if (!isExtracting(status)) {
        await queryClient.invalidateQueries({ queryKey: documentKeys.list });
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
