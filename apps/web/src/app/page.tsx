import { DocumentsTable } from '@/components/documents-table';
import { UploadCards } from '@/components/upload-cards';
import { UploadForm } from '@/components/upload-form';

// Uploads stay above the document table until extraction finishes.
export default function Home() {
  return (
    <main className="mx-auto max-w-6xl space-y-7 px-4 py-8 sm:px-8 sm:py-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Documents</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage uploads and review extracted fields.
          </p>
        </div>
        <UploadForm />
      </header>
      <UploadCards />
      <DocumentsTable />
    </main>
  );
}
