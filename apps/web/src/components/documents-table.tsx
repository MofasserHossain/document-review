'use client';

import Link from 'next/link';

import { ExtractionStatus } from '@/components/extraction-status';
import { ReviewStatus } from '@/components/review-status';
import { useDocuments } from '@/queries/documents';

function documentTypeLabel(type: string) {
  if (type === 'market_report') {
    return 'Market report';
  }
  return type.charAt(0).toUpperCase() + type.slice(1);
}

// Each document with its latest version's extraction status and review progress. The list keeps
// its last rows when a load fails, and shows the error above them.
export function DocumentsTable() {
  const { data: documents, error, isPending } = useDocuments();
  return (
    <>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error.message}
        </p>
      )}
      {isPending && <output className="text-sm text-muted-foreground">Loading documents…</output>}
      {documents?.length === 0 && (
        <p className="rounded-xl border bg-white p-6 text-sm text-muted-foreground">
          No documents yet.
        </p>
      )}
      {documents && documents.length > 0 && (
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
              {documents.map((doc) => {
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
    </>
  );
}
