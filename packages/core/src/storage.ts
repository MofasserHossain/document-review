import { GcsStorageAdapter, gcsConfigFromEnv } from './storage/gcs-storage-adapter.ts';
import { StorageProvider } from './storage/storage-provider.ts';

export { StorageObjectNotFoundError } from './storage/storage-adapter.ts';
export { PdfTooLargeError } from './storage/storage-provider.ts';

let storage: StorageProvider | undefined;

// The only code that chooses the bucket vendor. Another vendor needs its own StorageAdapter class
// passed in here. The web app and worker keep calling the same StorageProvider methods.
export function getStorage() {
  storage ??= new StorageProvider(new GcsStorageAdapter(gcsConfigFromEnv()));
  return storage;
}
