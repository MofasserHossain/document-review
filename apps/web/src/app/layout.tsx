import './globals.css';

import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { QueryProvider } from '@/context/query-provider';
import { UploadsProvider } from '@/context/uploads-context';

export const metadata: Metadata = {
  title: { default: 'Document Review', template: '%s · Document Review' },
  description: 'Review extracted PDF fields against their source.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <QueryProvider>
          <UploadsProvider>{children}</UploadsProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
