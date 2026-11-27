'use client';

import { useDocument } from '@/queries/documents';

// The selected version's own PDF, in the browser's viewer.
export function PdfPanel({ documentId }: { documentId: string }) {
  const version = useDocument(documentId).data?.selectedVersion;
  if (!version) {
    return null;
  }
  const pdf = `/api/documents/${documentId}/pdf?version=${version.id}`;
  return (
    <section
      className="min-w-0 overflow-hidden rounded-xl border bg-white shadow-sm lg:sticky lg:top-4"
      aria-label="Source PDF"
    >
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <h2 className="text-sm font-semibold">Source PDF</h2>
        <a href={pdf} className="text-sm font-medium text-primary hover:underline">
          Open PDF
        </a>
      </div>
      <iframe
        title={`Source PDF version ${version.number}`}
        className="block h-[65vh] w-full lg:h-[calc(100dvh-7rem)]"
        src={pdf}
      />
    </section>
  );
}
