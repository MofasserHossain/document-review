// What a bucket vendor must provide. StorageProvider keeps the app's storage rules and calls only
// this interface, so changing vendors means a new adapter class and no change to its callers.

// How the browser sends a file straight to the bucket.
export type SignedUpload = {
  url: string;
  method: 'PUT' | 'POST';
  headers: Record<string, string>;
};

export type StoredObject = { key: string; updatedAt: Date };

export interface StorageAdapter {
  // Fails when the bucket is unreachable. A local emulator creates its bucket instead.
  ensureBucket(): Promise<void>;
  signUpload(key: string, contentType: string, expiresInSeconds: number): Promise<SignedUpload>;
  // Stops when the signal aborts. A missing object fails with StorageObjectNotFoundError.
  read(key: string, signal: AbortSignal): AsyncIterable<Uint8Array>;
  write(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  // Succeeds when the object is already gone.
  delete(key: string): Promise<void>;
  // Yields the objects under a prefix one listing page at a time.
  list(prefix: string): AsyncIterable<StoredObject[]>;
}

// The message can reach reviewers as a failure reason, so the object key stays in a property for
// server logs only.
export class StorageObjectNotFoundError extends Error {
  override name = 'StorageObjectNotFoundError';
  readonly key: string;

  constructor(key: string, options?: ErrorOptions) {
    super('The PDF is missing from storage.', options);
    this.key = key;
  }
}
