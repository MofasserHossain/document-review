import { useSearchParams } from 'next/navigation';

// The review page's version, kept in the URL as ?version=<versionId> so a reload or a copied link
// keeps it. Without the parameter, the page shows the current version.
export function useSelectedVersion() {
  return useSearchParams().get('version') ?? undefined;
}

// Changes the version in the URL. Updating history without a navigation leaves the server-rendered
// page as it is, and Next.js passes the new parameter to useSearchParams.
export function selectVersion(version: string | undefined) {
  const url = new URL(window.location.href);
  if (version) {
    url.searchParams.set('version', version);
  } else {
    url.searchParams.delete('version');
  }
  window.history.replaceState(null, '', url);
}
