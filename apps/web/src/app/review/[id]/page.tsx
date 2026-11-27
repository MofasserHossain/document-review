import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { DocumentAlert } from '@/components/document-alert';
import { DocumentStatus } from '@/components/document-status';
import { FieldList } from '@/components/field-list';
import { PdfPanel } from '@/components/pdf-panel';
import { UploadCards } from '@/components/upload-cards';
import { VersionControls } from '@/components/version-controls';
import { documentTitle } from '@/lib/document-title';

export async function generateMetadata({ params }: PageProps<'/review/[id]'>): Promise<Metadata> {
  const title = await documentTitle((await params).id);
  return title ? { title } : {};
}

// The server renders the document's title, which is set once when the document is created.
// Statuses, versions, fields and uploads load and poll in the browser.
export default async function ReviewPage({ params }: PageProps<'/review/[id]'>) {
  const { id } = await params;
  const title = await documentTitle(id);
  if (!title) {
    notFound();
  }
  return (
    <main className="w-full space-y-5 px-4 py-6 sm:px-8 2xl:px-10">
      <Link href="/" className="text-sm font-medium text-primary hover:underline">
        ← All documents
      </Link>
      <DocumentAlert documentId={id} />
      <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
        <div className="min-w-0 space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight wrap-break-word sm:text-3xl">
            {title}
          </h1>
          <DocumentStatus documentId={id} />
        </div>
        <VersionControls documentId={id} />
      </header>
      <UploadCards />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(21rem,2fr)_minmax(0,3fr)]">
        <section className="min-w-0 space-y-3" aria-label="Extracted fields">
          <h2 className="text-lg font-semibold">Extracted fields</h2>
          <FieldList documentId={id} />
        </section>
        <PdfPanel documentId={id} />
      </div>
    </main>
  );
}
