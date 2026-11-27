import Link from 'next/link';

// Shown for a review link whose ID is malformed or whose document doesn't exist.
export default function DocumentNotFound() {
  return (
    <main className="mx-auto max-w-6xl space-y-3 px-4 py-8 sm:px-8 sm:py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Document not found</h1>
      <p className="text-sm text-muted-foreground">
        The link may be incomplete, or the document may not exist.
      </p>
      <Link href="/" className="text-sm font-medium text-primary hover:underline">
        ← All documents
      </Link>
    </main>
  );
}
