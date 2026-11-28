// A failed API request. Its status tells a server failure, which may pass on a retry, from a client
// error such as a missing document, which won't.
export class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'RequestError';
    this.status = status;
  }
}

// Calls an API route and returns its JSON. A body makes it a POST. A failed response throws a
// RequestError carrying the API's `error` message.
export async function request<T = unknown>(
  url: string,
  body?: unknown,
  headers?: Record<string, string>,
): Promise<T> {
  const multipart = body instanceof FormData;
  const response = await fetch(
    url,
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: multipart ? headers : { 'Content-Type': 'application/json', ...headers },
          body: multipart ? body : JSON.stringify(body),
        },
  );
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as { error?: unknown } | null;
    throw new RequestError(
      response.status,
      typeof failure?.error === 'string' ? failure.error : 'Request failed.',
    );
  }
  return (await response.json()) as T;
}
