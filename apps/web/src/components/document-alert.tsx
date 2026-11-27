'use client';

import { useDocument } from '@/queries/documents';

// The review page's load failure. The last loaded document stays on screen below it while a server
// failure is retried.
export function DocumentAlert({ documentId }: { documentId: string }) {
  const { error } = useDocument(documentId);
  if (!error) {
    return null;
  }
  return (
    <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      {error.message}
    </p>
  );
}
