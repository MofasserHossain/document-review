'use client';

import { useState } from 'react';

import { Skeleton } from '@/components/ui/skeleton';
import { useDocument } from '@/queries/documents';

const pdfHeight = 'h-[65vh] w-full lg:h-[calc(100dvh-7rem)]';

function PdfFrame({ src, number }: { src: string; number: number }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="relative" aria-busy={!loaded}>
      {!loaded && (
        <div className="pointer-events-none absolute inset-0 bg-white">
          <output className="sr-only">Loading source PDF…</output>
          <Skeleton className={pdfHeight} />
        </div>
      )}
      <iframe
        title={`Source PDF version ${number}`}
        className={`block ${pdfHeight}`}
        src={src}
        onLoad={() => setLoaded(true)}
      />
    </div>
  );
}

export function PdfPanel({ documentId }: { documentId: string }) {
  const { data, isPending, isPlaceholderData } = useDocument(documentId);
  const version = data?.selectedVersion;
  const loading = isPending || isPlaceholderData;
  if (!version && !loading) {
    return null;
  }
  const pdf =
    version && !loading ? `/api/documents/${documentId}/pdf?version=${version.id}` : undefined;
  return (
    <section
      className="min-w-0 overflow-hidden rounded-xl border bg-white shadow-sm lg:sticky lg:top-4"
      aria-label="Source PDF"
    >
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <h2 className="text-sm font-semibold">Source PDF</h2>
        {pdf && (
          <a href={pdf} className="text-sm font-medium text-primary hover:underline">
            Open PDF
          </a>
        )}
      </div>
      {pdf && version ? (
        <PdfFrame key={pdf} src={pdf} number={version.number} />
      ) : (
        <Skeleton className={pdfHeight} />
      )}
    </section>
  );
}
