'use client';

import { useId } from 'react';

import { SelectField } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { UploadForm } from '@/components/upload-form';
import { selectVersion } from '@/hooks/use-selected-version';
import { isExtracting } from '@/lib/polling';
import { useDocument } from '@/queries/documents';

// Chooses the version to show, and uploads a revision once the current version has finished
// extracting. Choosing the current version drops the parameter from the URL.
export function VersionControls({ documentId }: { documentId: string }) {
  const controlId = useId();
  const { data: detail, isPending, isPlaceholderData } = useDocument(documentId);
  if (isPending) {
    return <Skeleton className="h-9 w-64" />;
  }
  if (!detail) {
    return null;
  }
  const current = detail.currentVersion.id;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="grid gap-1 text-sm font-medium">
        <label htmlFor={controlId}>Version</label>
        <SelectField
          id={controlId}
          value={detail.selectedVersion.id}
          onValueChange={(value) => selectVersion(value === current ? undefined : value)}
          options={detail.versions.map((item) => ({
            value: item.id,
            label: `Version ${item.number}${item.id === current ? ' (current)' : ''}`,
          }))}
        />
      </div>
      <UploadForm
        documentId={documentId}
        disabled={isPlaceholderData || isExtracting(detail.currentVersion.status)}
      />
    </div>
  );
}
