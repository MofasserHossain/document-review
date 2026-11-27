'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { request } from '@/lib/review-client';
import type { DocumentType } from '@/lib/schemas';

export type UploadIntent = {
  id: string;
  filename: string;
  status: string;
  failure: string | null;
};

export type LocalUpload = {
  key: string;
  uploadId?: string;
  filename: string;
  phase: 'transferring' | 'verifying' | 'failed';
  progress: number;
  error?: string;
};

type AcceptedUpload = {
  id: string;
  status: string;
  currentVersion: { id: string; number: number; status: string };
};

function reason(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

// XHR reports upload progress; fetch does not.
function transfer(url: string, file: File, onProgress: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', 'application/pdf');
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) {
        onProgress(event.loaded / event.total);
      }
    });
    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`The PDF transfer failed with HTTP ${xhr.status}.`));
      }
    });
    xhr.addEventListener('error', () => {
      reject(new Error('The PDF transfer failed. Check the connection and try again.'));
    });
    xhr.addEventListener('abort', () => {
      reject(new Error('The PDF transfer was interrupted.'));
    });
    xhr.send(file);
  });
}

// Transfer progress lives in the browser. The server records each upload's outcome, so another
// window or a reload still shows uploads in progress and failed uploads.
export function useUploads({
  documentId,
  onAccepted,
}: {
  documentId?: string;
  onAccepted: (upload: AcceptedUpload) => void;
}) {
  const [uploads, setUploads] = useState<LocalUpload[]>([]);
  const nextKey = useRef(0);
  const inFlight = useRef(new Set<string>());
  const accepted = useRef(onAccepted);

  useEffect(() => {
    accepted.current = onAccepted;
  }, [onAccepted]);

  useEffect(() => {
    function reportUnfinished() {
      for (const uploadId of inFlight.current) {
        navigator.sendBeacon(
          `/api/upload-intents/${uploadId}/failure`,
          new Blob([JSON.stringify({ reason: 'The page closed before the upload finished.' })], {
            type: 'application/json',
          }),
        );
      }
    }
    window.addEventListener('pagehide', reportUnfinished);
    return () => window.removeEventListener('pagehide', reportUnfinished);
  }, []);

  const start = useCallback(
    async (file: File, type: DocumentType) => {
      nextKey.current += 1;
      const key = `upload-${nextKey.current}`;
      const update = (patch: Partial<LocalUpload>) => {
        setUploads((items) =>
          items.map((item) => (item.key === key ? { ...item, ...patch } : item)),
        );
      };
      setUploads((items) => [
        ...items,
        { key, filename: file.name, phase: 'transferring', progress: 0 },
      ]);
      try {
        const intent = await request<{ uploadId: string; url: string }>('/api/upload-intents', {
          type: documentId ? undefined : type,
          filename: file.name,
          size: file.size,
          documentId,
        });
        update({ uploadId: intent.uploadId });
        inFlight.current.add(intent.uploadId);
        try {
          await transfer(intent.url, file, (progress) => update({ progress }));
        } catch (error) {
          await request(`/api/upload-intents/${intent.uploadId}/failure`, {
            reason: reason(error, 'The PDF transfer failed.'),
          }).catch(() => undefined);
          throw error;
        } finally {
          inFlight.current.delete(intent.uploadId);
        }
        update({ phase: 'verifying', progress: 1 });
        const result = await request<AcceptedUpload>(
          documentId ? `/api/documents/${documentId}/versions` : '/api/documents',
          { uploadId: intent.uploadId },
        );
        setUploads((items) => items.filter((item) => item.key !== key));
        accepted.current(result);
      } catch (error) {
        update({ phase: 'failed', error: reason(error, 'The upload failed.') });
      }
    },
    [documentId],
  );

  const dismiss = useCallback(async (card: { key: string; uploadId?: string }) => {
    if (card.uploadId) {
      await request(`/api/upload-intents/${card.uploadId}/dismiss`, {});
    }
    setUploads((items) => items.filter((item) => item.key !== card.key));
  }, []);

  return { uploads, start, dismiss };
}
