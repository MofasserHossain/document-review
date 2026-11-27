import { isServer, QueryClient } from '@tanstack/react-query';

// A query doesn't retry inside one fetch. Each schedules its next try with pollWhile, so a failure
// shows at once and a client error isn't repeated.
function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

let browserClient: QueryClient | undefined;

// One client for the browser session. Each server render gets its own, so no cached data is shared
// between requests.
export function getQueryClient() {
  if (isServer) {
    return makeQueryClient();
  }
  browserClient ??= makeQueryClient();
  return browserClient;
}
