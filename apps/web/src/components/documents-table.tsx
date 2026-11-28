'use client';

import Link from 'next/link';
import { useState } from 'react';

import { ExtractionStatus } from '@/components/extraction-status';
import { ReviewStatus } from '@/components/review-status';
import { Button } from '@/components/ui/button';
import { isExtracting } from '@/lib/polling';
import { useDocuments, useProcessingDocuments } from '@/queries/documents';

function documentTypeLabel(type: string) {
  if (type === 'market_report') {
    return 'Market report';
  }
  return type.charAt(0).toUpperCase() + type.slice(1);
}

// Each document with its latest version's extraction status and review progress. The list keeps
// its last rows when a load fails, and shows the error above them.
export function DocumentsTable() {
  const [cursors, setCursors] = useState<string[]>([]);
  const { data, error, isPending, isPlaceholderData } = useDocuments(cursors.at(-1));
  const processing = useProcessingDocuments();
  const extracted = data?.documents ?? [];
  const uploads = processing.data ?? [];
  const loadError = error ?? processing.error;
  const nextCursor = data?.nextCursor;
  return (
    <>
      {loadError && (
        <p role="alert" className="text-sm text-red-700">
          {loadError.message}
        </p>
      )}
      {isPending && <output className="text-sm text-muted-foreground">Loading documents…</output>}
      {data?.documents.length === 0 && (
        <p className="rounded-xl border bg-white p-6 text-sm text-muted-foreground">
          No documents yet.
        </p>
      )}
      {uploads.length > 0 && (
        <ul aria-label="Uploads" className="space-y-2">
          {uploads.map((doc) => {
            return (
              <li key={doc.id}>
                <Link
                  href={`/review/${doc.id}`}
                  prefetch={false}
                  className="flex items-center justify-between gap-3 rounded-lg border bg-white px-4 py-3 text-sm hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <div className="min-w-0">
                    <p className="font-medium wrap-break-word">{doc.title}</p>
                    <p className="text-xs text-muted-foreground">Version {doc.number}</p>
                  </div>
                  {isExtracting(doc.status) ? (
                    <span className="text-muted-foreground">Processing</span>
                  ) : (
                    <ExtractionStatus status={doc.status} />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {extracted.length > 0 && (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table
            className="w-full border-collapse text-left text-sm"
            aria-label="Uploaded documents"
          >
            <thead className="border-b bg-muted/40 text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  Document
                </th>
                <th scope="col" className="hidden px-4 py-3 font-medium sm:table-cell">
                  Version
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Status
                </th>
                <th scope="col" className="hidden px-4 py-3 font-medium md:table-cell">
                  Review
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {extracted.map((doc) => {
                const version = doc.versions[0];
                return (
                  <tr key={doc.id} className="relative focus-within:bg-muted/40 hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <Link
                        href={`/review/${doc.id}`}
                        prefetch={false}
                        className="font-medium wrap-break-word underline-offset-4 after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {doc.title}
                      </Link>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {documentTypeLabel(doc.type)}
                        <span className="sm:hidden">{version ? ` · v${version.number}` : ''}</span>
                      </p>
                    </td>
                    <td className="hidden px-4 py-3 whitespace-nowrap text-muted-foreground sm:table-cell">
                      {version ? `v${version.number}` : '—'}
                    </td>
                    <td className="px-4 py-3">
                      {version && <ExtractionStatus status={version.status} />}
                      {version?.status === 'extracted' && (
                        <div className="mt-1 md:hidden">
                          <ReviewStatus progress={version.progress} />
                        </div>
                      )}
                    </td>
                    <td className="hidden px-4 py-3 whitespace-nowrap text-muted-foreground md:table-cell">
                      {version?.status === 'extracted' ? (
                        <ReviewStatus progress={version.progress} />
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {(cursors.length > 0 || nextCursor) && (
        <nav aria-label="Document pages" className="flex items-center justify-end gap-2">
          <Button
            variant="outline"
            disabled={isPlaceholderData || cursors.length === 0}
            onClick={() => setCursors((history) => history.slice(0, -1))}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            disabled={isPlaceholderData || !nextCursor}
            onClick={() => {
              if (nextCursor) {
                setCursors((history) => [...history, nextCursor]);
              }
            }}
          >
            Next
          </Button>
        </nav>
      )}
    </>
  );
}
