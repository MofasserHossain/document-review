'use client';

import { ExtractionFailure } from '@/components/extraction-failure';
import { FieldCard } from '@/components/field-card';
import { Skeleton } from '@/components/ui/skeleton';
import { isExtracting } from '@/lib/polling';
import { useDocument } from '@/queries/documents';

// The selected version's extracted fields. Only the current version can be reviewed.
export function FieldList({ documentId }: { documentId: string }) {
  const { data: detail, isPending, isPlaceholderData } = useDocument(documentId);
  if (isPending || isPlaceholderData) {
    return (
      <div className="space-y-3" aria-busy="true">
        <output className="sr-only">
          {isPlaceholderData ? 'Loading version…' : 'Loading document…'}
        </output>
        <Skeleton className="h-4 w-3/4" />
        {[1, 2, 3].map((row) => (
          <div key={row} className="space-y-3 rounded-lg border bg-white p-3.5">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-10 w-full" />
          </div>
        ))}
      </div>
    );
  }
  if (!detail) {
    return null;
  }
  const version = detail.selectedVersion;
  const current = version.id === detail.currentVersion.id;
  const { progress } = version;
  return (
    <>
      {version.status === 'extracted' && (
        <p className="text-sm text-muted-foreground">
          {progress.pending} pending · {progress.approved} approved · {progress.corrected} corrected
          · {progress.carriedOver} carried over
        </p>
      )}
      {!current && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Version {version.number} is read-only. Review version {detail.currentVersion.number}, the
          current version.
        </p>
      )}
      {isExtracting(version.status) && (
        <output className="block rounded-xl border bg-white p-4 text-sm">
          Extraction is in progress.
        </output>
      )}
      {version.failure && (
        <ExtractionFailure documentId={documentId} failure={version.failure} retryable={current} />
      )}
      {version.values.map((field) => (
        <FieldCard key={field.id} field={field} readOnly={!current} />
      ))}
    </>
  );
}
