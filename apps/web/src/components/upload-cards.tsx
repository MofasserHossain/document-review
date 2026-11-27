import { Button } from '@/components/ui/button';
import type { LocalUpload, UploadIntent } from '@/lib/use-uploads';
import { cn } from '@/lib/utils';

type Card = {
  key: string;
  uploadId?: string;
  filename: string;
  state: LocalUpload['phase'] | 'elsewhere';
  progress: number;
  message?: string;
};

// Uploads that are in progress or failed. An accepted upload disappears and its version takes over.
export function UploadCards({
  local,
  remote,
  onDismiss,
}: {
  local: LocalUpload[];
  remote: UploadIntent[];
  onDismiss: (card: { key: string; uploadId?: string }) => void;
}) {
  const localIds = new Set(local.map((upload) => upload.uploadId));
  const cards: Card[] = [
    ...local.map((upload) => ({
      key: upload.key,
      uploadId: upload.uploadId,
      filename: upload.filename,
      state: upload.phase,
      progress: upload.progress,
      message: upload.error,
    })),
    ...remote
      .filter((intent) => !localIds.has(intent.id))
      .map((intent) => ({
        key: intent.id,
        uploadId: intent.id,
        filename: intent.filename,
        state: intent.status === 'failed' ? ('failed' as const) : ('elsewhere' as const),
        progress: 0,
        message: intent.failure ?? undefined,
      })),
  ];
  if (!cards.length) {
    return null;
  }
  return (
    <ul aria-label="Uploads" className="space-y-2">
      {cards.map((card) => (
        <li
          key={card.key}
          className={cn(
            'flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white px-4 py-3 text-sm',
            card.state === 'failed' && 'border-red-200 bg-red-50',
          )}
        >
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="font-medium break-all">{card.filename}</p>
            {card.state === 'transferring' && (
              <div className="space-y-1">
                <progress
                  className="h-1.5 w-full max-w-xs accent-primary"
                  value={card.progress}
                  max={1}
                  aria-label={`Uploading ${card.filename}`}
                />
                <p className="text-muted-foreground">
                  Uploading {Math.round(card.progress * 100)}%
                </p>
              </div>
            )}
            {card.state === 'verifying' && (
              <p className="text-muted-foreground">Verifying the PDF…</p>
            )}
            {card.state === 'elsewhere' && (
              <p className="text-muted-foreground">Uploading in another window.</p>
            )}
            {card.state === 'failed' && (
              <p className="text-red-800">
                Upload failed: {card.message ?? 'The upload did not finish.'}
              </p>
            )}
          </div>
          {(card.state === 'failed' || card.state === 'elsewhere') && (
            <Button type="button" variant="outline" onClick={() => onDismiss(card)}>
              Dismiss
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
