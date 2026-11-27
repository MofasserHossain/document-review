import Link from 'next/link';

// Shown for any address that matches no page. A review link to a missing document has its own.
export default function NotFound() {
  return (
    <main className="mx-auto max-w-6xl space-y-3 px-4 py-8 sm:px-8 sm:py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-sm text-muted-foreground">There is no page at this address.</p>
      <Link href="/" className="text-sm font-medium text-primary hover:underline">
        ← All documents
      </Link>
    </main>
  );
}
