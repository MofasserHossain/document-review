import { RequestError } from './http.ts';

// Poll the review detail while its extraction is active.
const pollInterval = 2000;
// After a network or server failure, a page asks again every 3 seconds until a load succeeds.
const retryInterval = 3000;

export function isExtracting(status: string | undefined) {
  return status === 'queued' || status === 'extracting';
}

// A network failure or a 5xx may pass on a later try. A 4xx, such as a missing document, won't.
function isRetryable(error: unknown) {
  return !(error instanceof RequestError) || error.status >= 500;
}

export function detailInProgress(detail: {
  currentVersion: { status: string };
  selectedVersion: { status: string };
}) {
  return isExtracting(detail.currentVersion.status) || isExtracting(detail.selectedVersion.status);
}

export function uploadsInProgress(uploads: { status: string }[]) {
  return uploads.some((upload) => uploadInProgress(upload));
}

// Once an accepted upload reaches a terminal extraction status, it leaves the upload list.
type Upload = { id: string; status: string };

function uploadInProgress(upload: { status: string }) {
  return upload.status === 'uploading' || isExtracting(upload.status);
}

export function uploadFinished(before: Upload[] | undefined, after: Upload[]) {
  const remaining = new Set(after.map((upload) => upload.id));
  return Boolean(before?.some((upload) => uploadInProgress(upload) && !remaining.has(upload.id)));
}

// The part of a TanStack query that pollWhile reads. Its error type is what the queries infer.
type QueryState<T> = { state: { status: string; error: Error | null; data: T | undefined } };

// A query's refetchInterval. After a failed load, retry in 3 seconds unless it was a client error.
// Otherwise poll at the active interval while the loaded data shows work in progress, and stop when it
// doesn't. The last loaded data stays on screen in both cases.
export function pollWhile<T>(inProgress?: (data: T) => boolean, interval = pollInterval) {
  return ({ state }: QueryState<T>): number | false => {
    if (state.status === 'error') {
      return isRetryable(state.error) ? retryInterval : false;
    }
    return state.data !== undefined && inProgress?.(state.data) ? interval : false;
  };
}
