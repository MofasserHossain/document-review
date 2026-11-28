'use client';

import { Button } from '@/components/ui/button';
import { useRetryExtraction } from '@/queries/documents';

// Why the version failed. Only the current version can be retried, and Retry queues its same PDF.
export function ExtractionFailure({
  documentId,
  failure,
  retryable,
}: {
  documentId: string;
  failure: string;
  retryable: boolean;
}) {
  const retry = useRetryExtraction(documentId);
  return (
    <div className="space-y-3 rounded-xl border bg-white p-4">
      <p className="text-sm text-red-800">{failure}</p>
      {retry.error && (
        <p role="alert" className="text-sm text-red-700">
          {retry.error.message}
        </p>
      )}
      {retryable && (
        <Button disabled={retry.isPending} onClick={() => retry.mutate()}>
          {retry.isPending ? 'Retrying…' : 'Retry extraction'}
        </Button>
      )}
    </div>
  );
}
