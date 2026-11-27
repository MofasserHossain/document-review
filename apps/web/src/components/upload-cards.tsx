'use client';

import { Button } from '@/components/ui/button';
import { useUploadsContext } from '@/context/uploads-context';
import { cn } from '@/lib/utils';
import { useDismissUpload, useUploadIntents } from '@/queries/upload-intents';

export function UploadCards() {
  const { documentId, uploads, forget } = useUploadsContext();
  const { data: remote = [], error, isPending, isFetching, refetch } = useUploadIntents(documentId);
  const dismiss = useDismissUpload(documentId);
  const local = uploads.filter((upload) => upload.documentId === documentId);
  const localIds = new Set(local.map((upload) => upload.uploadId));
  const cards = [
    ...local.map((upload) => ({
      key: upload.key,
      uploadId: upload.uploadId,
      filename: upload.filename,
      failed: upload.phase === 'failed',
      message: upload.error,
    })),
    ...remote
      .filter((intent) => !localIds.has(intent.id))
      .map((intent) => ({
        key: intent.id,
        uploadId: intent.id,
        filename: intent.filename,
        failed: intent.status === 'failed',
        message: intent.failure,
      })),
  ];

  const list = cards.length > 0 && (
    <ul aria-label="Uploads" className="space-y-2">
      {cards.map((card) => {
        const dismissing = Boolean(card.uploadId && dismiss.variables === card.uploadId);
        return (
          <li
            key={card.key}
            className={cn(
              'flex items-center justify-between gap-3 rounded-lg border bg-white px-4 py-3 text-sm',
              card.failed && 'border-red-200 bg-red-50',
            )}
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium break-all">{card.filename}</p>
              {card.failed && (
                <p className="mt-1 text-red-800">
                  Upload failed: {card.message ?? 'The upload did not finish.'}
                </p>
              )}
              {dismissing && dismiss.error && (
                <p role="alert" className="mt-1 text-red-800">
                  {dismiss.error.message}
                </p>
              )}
            </div>
            {card.failed ? (
              <Button
                type="button"
                variant="outline"
                disabled={dismissing && dismiss.isPending}
                onClick={() => {
                  if (card.uploadId) {
                    dismiss.mutate(card.uploadId, { onSuccess: () => forget(card.key) });
                  } else {
                    forget(card.key);
                  }
                }}
              >
                Dismiss
              </Button>
            ) : (
              <output
                aria-label="Processing"
                className="size-4 shrink-0 rounded-full border-2 border-muted-foreground/30 border-t-primary motion-safe:animate-spin"
              />
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      {isPending && !cards.length && (
        <output className="block text-sm text-muted-foreground">Loading uploads…</output>
      )}
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm">
          <p role="alert" className="text-red-800">
            Could not load uploads. {error.message}
          </p>
          <Button
            type="button"
            variant="outline"
            aria-label="Retry loading uploads"
            disabled={isFetching}
            onClick={() => {
              void refetch();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {list}
    </>
  );
}
