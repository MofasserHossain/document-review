'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { ExtractionStatus } from '@/components/extraction-status';
import { UploadForm } from '@/components/upload-form';
import { documentTypeLabel, isExtracting, request, type Document } from '@/lib/review-client';

export default function Home() {
  const router = useRouter();
  const [documents, setDocuments] = useState<Document[]>();
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const list = await request<Document[]>('/api/documents');
        if (!cancelled) {
          setDocuments(list);
          setError('');
          if (list.some((doc) => isExtracting(doc.versions[0]?.status))) {
            timer = setTimeout(() => void refresh(), 2000);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setError(error instanceof Error ? error.message : 'Could not load documents.');
          timer = setTimeout(() => void refresh(), 3000);
        }
      }
    }
    void refresh();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  return (
    <main className="mx-auto max-w-6xl space-y-7 px-4 py-8 sm:px-8 sm:py-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Documents</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage uploads and review extracted fields.
          </p>
        </div>
        <UploadForm onUploaded={(id) => router.push(`/review/${id}`)} />
      </header>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {!documents && !error && (
        <output className="text-sm text-muted-foreground">Loading documents…</output>
      )}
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
                  <tr key={doc.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <Link
                        href={`/review/${doc.id}`}
                        className="font-medium break-words underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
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
                        <p className="mt-1 text-xs whitespace-nowrap text-muted-foreground md:hidden">
                          {version.progress.pending
                            ? `${version.progress.pending} pending`
                            : 'Complete'}
                        </p>
                      )}
                    </td>
                    <td className="hidden px-4 py-3 whitespace-nowrap text-muted-foreground md:table-cell">
                      {version?.status === 'extracted'
                        ? version.progress.pending
                          ? `${version.progress.pending} pending`
                          : 'Complete'
                        : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
