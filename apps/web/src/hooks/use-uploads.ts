import { useCallback, useEffect, useRef, useState } from 'react';

import { request } from '@/lib/http';
import type { DocumentType } from '@/lib/schemas';

export type LocalUpload = {
  key: string;
  // The document a revision belongs to. A new document has none.
  documentId?: string;
  uploadId?: string;
  filename: string;
  phase: 'transferring' | 'verifying' | 'failed';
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

function transfer(url: string, file: File) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', 'application/pdf');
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

// Runs this window's uploads: an upload intent, the PDF transfer, then the
// finalize call. The server records each upload's outcome,
// so another window or a reload still shows uploads in progress and failed uploads. Each upload
// keeps the document it was started for, so navigating doesn't change where it goes.
export function useUploads({
  onAccepted,
}: {
  onAccepted: (
    upload: AcceptedUpload,
    intent: { id: string; filename: string; targetId?: string },
  ) => Promise<void>;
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

  const start = useCallback(async (file: File, type: DocumentType, documentId?: string) => {
    nextKey.current += 1;
    const key = `upload-${nextKey.current}`;
    const update = (patch: Partial<LocalUpload>) => {
      setUploads((items) => items.map((item) => (item.key === key ? { ...item, ...patch } : item)));
    };
    setUploads((items) => [
      ...items,
      { key, documentId, filename: file.name, phase: 'transferring' },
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
        await transfer(intent.url, file);
      } catch (error) {
        await request(`/api/upload-intents/${intent.uploadId}/failure`, {
          reason: reason(error, 'The PDF transfer failed.'),
        }).catch(() => undefined);
        throw error;
      } finally {
        inFlight.current.delete(intent.uploadId);
      }
      update({ phase: 'verifying' });
      const result = await request<AcceptedUpload>(
        documentId ? `/api/documents/${documentId}/versions` : '/api/documents',
        { uploadId: intent.uploadId },
      );
      await accepted.current(result, {
        id: intent.uploadId,
        filename: file.name,
        targetId: documentId,
      });
      setUploads((items) => items.filter((item) => item.key !== key));
    } catch (error) {
      update({ phase: 'failed', error: reason(error, 'The upload failed.') });
    }
  }, []);

  // Drops a card this window shows. Dismissing a recorded upload on the server is a mutation.
  const forget = useCallback((key: string) => {
    setUploads((items) => items.filter((item) => item.key !== key));
  }, []);

  return { uploads, start, forget };
}
