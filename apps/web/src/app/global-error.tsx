'use client';

import './globals.css';

import { Button } from '@/components/ui/button';

// Replaces the root layout when the layout itself fails, such as its query or upload providers, so
// it renders its own document.
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <main className="mx-auto max-w-6xl space-y-3 px-4 py-8 sm:px-8 sm:py-12">
          <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
          <p className="text-sm text-muted-foreground">The app could not load. Try again.</p>
          <Button type="button" onClick={() => retry()}>
            Try again
          </Button>
        </main>
      </body>
    </html>
  );
}
