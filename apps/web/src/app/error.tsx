'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';

import { Button } from '@/components/ui/button';

// Catches an error thrown while rendering any page. Trying again drops the cached API data, which
// may be what failed, and renders the page again with fresh server data. A server error's digest
// matches the line in the server log.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const queryClient = useQueryClient();
  const digest =
    error instanceof Error && 'digest' in error && typeof error.digest === 'string'
      ? error.digest
      : undefined;
  return (
    <main className="mx-auto max-w-6xl space-y-3 px-4 py-8 sm:px-8 sm:py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="text-sm text-muted-foreground">
        This page could not be shown. Try again, or go back to the document list.
      </p>
      {digest && <p className="text-xs text-muted-foreground">Reference: {digest}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          onClick={() => {
            queryClient.clear();
            retry();
          }}
        >
          Try again
        </Button>
        <Link href="/" className="text-sm font-medium text-primary hover:underline">
          ← All documents
        </Link>
      </div>
    </main>
  );
}
