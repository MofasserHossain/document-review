'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { ExtractionStatus } from '@/components/extraction-status';
import { ReviewStatus } from '@/components/review-status';
import { UploadCards } from '@/components/upload-cards';
import { UploadForm } from '@/components/upload-form';
import { documentTypeLabel, isExtracting, request, type Document } from '@/lib/review-client';
import { useUploads, type UploadIntent } from '@/lib/use-uploads';

export default function Home() {
  const router = useRouter();
  const [documents, setDocuments] = useState<Document[]>();
  const [intents, setIntents] = useState<UploadIntent[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState('');
  const { uploads, start, dismiss } = useUploads({
    onAccepted: (upload) => router.push(`/review/${upload.id}`),
  });

  // Polls only while an extraction or an upload is in progress.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const [list, pending] = await Promise.all([
          request<Document[]>('/api/documents'),
          request<UploadIntent[]>('/api/upload-intents'),
        ]);
        if (!cancelled) {
          setDocuments(list);
          setIntents(pending);
          setError('');
          if (
            list.some((doc) => isExtracting(doc.versions[0]?.status)) ||
            pending.some((intent) => intent.status === 'uploading')
          ) {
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
  }, [refreshKey]);

  async function dismissCard(card: { key: string; uploadId?: string }) {
    try {
      await dismiss(card);
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The upload could not be dismissed.');
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-7 px-4 py-8 sm:px-8 sm:py-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Documents</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage uploads and review extracted fields.
          </p>
        </div>
        <UploadForm onStart={(file, type) => void start(file, type)} />
      </header>
      <UploadCards local={uploads} remote={intents} onDismiss={(card) => void dismissCard(card)} />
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
    </main>
  );
}
