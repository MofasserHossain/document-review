'use client';

import { ExtractionStatus } from '@/components/extraction-status';
import { ReviewStatus } from '@/components/review-status';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocument } from '@/queries/documents';

// The selected version's extraction status and, once extracted, its review state.
export function DocumentStatus({ documentId }: { documentId: string }) {
  const { data, isPending, isPlaceholderData } = useDocument(documentId);
  if (isPending || isPlaceholderData) {
    return <Skeleton className="h-5 w-32 rounded-full" />;
  }
  const version = data?.selectedVersion;
  if (!version) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ExtractionStatus status={version.status} />
      {version.status === 'extracted' && <ReviewStatus progress={version.progress} />}
    </div>
  );
}
