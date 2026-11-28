import { addAbortSignal } from 'node:stream';

import {
  ApiError,
  Storage,
  type Bucket,
  type GetFilesOptions,
  type GetFilesResponse,
  type StorageOptions,
} from '@google-cloud/storage';

import {
  StorageObjectNotFoundError,
  type SignedUpload,
  type StorageAdapter,
  type StoredObject,
} from './storage-adapter.ts';

type GcsConfig = {
  bucket: string;
  projectId?: string;
  // Service-account JSON. Without it, the SDK uses Application Default Credentials.
  credentials?: StorageOptions['credentials'];
  // fake-gcs-server, reached by the server at `endpoint` and by the browser at `publicEndpoint`.
  emulator?: { endpoint: string; publicEndpoint: string };
};

// Local Compose sets the emulator endpoints. Production leaves them unset and names a real bucket.
export function gcsConfigFromEnv(env: NodeJS.ProcessEnv = process.env): GcsConfig {
  const endpoint = env.GCS_EMULATOR_ENDPOINT || undefined;
  if (endpoint) {
    // The emulator never checks credentials, so a key here is ignored rather than parsed.
    return {
      bucket: env.GCS_BUCKET || 'documents',
      projectId: env.GCP_PROJECT_ID || 'local-review',
      credentials: undefined,
      emulator: { endpoint, publicEndpoint: env.GCS_EMULATOR_PUBLIC_ENDPOINT || endpoint },
    };
  }
  // Bucket names are global, so a default here could point at someone else's bucket.
  if (!env.GCS_BUCKET) {
    throw new Error('Set GCS_BUCKET to the private bucket that stores PDFs.');
  }
  const key = env.GCP_SERVICE_ACCOUNT_KEY || undefined;
  return {
    bucket: env.GCS_BUCKET,
    projectId: env.GCP_PROJECT_ID || undefined,
    credentials: key ? decodeServiceAccountKey(key) : undefined,
    emulator: undefined,
  };
}

function decodeServiceAccountKey(encoded: string): StorageOptions['credentials'] {
  try {
    return JSON.parse(
      Buffer.from(encoded, 'base64').toString('utf8'),
    ) as StorageOptions['credentials'];
  } catch (error) {
    throw new Error('GCP_SERVICE_ACCOUNT_KEY must be base64-encoded service-account JSON.', {
      cause: error,
    });
  }
}

export class GcsStorageAdapter implements StorageAdapter {
  private readonly bucket: Bucket;
  private readonly emulator: GcsConfig['emulator'];

  constructor({ bucket, projectId, credentials, emulator }: GcsConfig) {
    this.emulator = emulator;
    this.bucket = new Storage({
      projectId,
      credentials,
      apiEndpoint: emulator?.endpoint,
      // A stalled bucket fails the request instead of holding an upload or an extraction lease.
      timeout: 30_000,
    }).bucket(bucket);
  }

  async ensureBucket() {
    if (!this.emulator) {
      // A production bucket is provisioned with its CORS rule. Check that its objects are reachable.
      await this.bucket.getFiles({ maxResults: 1, autoPaginate: false });
      return;
    }
    const [exists] = await this.bucket.exists();
    if (!exists) {
      await this.bucket.create();
    }
  }

  async signUpload(
    key: string,
    contentType: string,
    expiresInSeconds: number,
  ): Promise<SignedUpload> {
    const headers = { 'Content-Type': contentType };
    if (this.emulator) {
      // The emulator does not verify signatures, so the browser uses its media upload API.
      const url = new URL(
        `/upload/storage/v1/b/${encodeURIComponent(this.bucket.name)}/o`,
        this.emulator.publicEndpoint,
      );
      url.search = new URLSearchParams({ uploadType: 'media', name: key }).toString();
      return { url: url.href, method: 'POST', headers };
    }
    const [url] = await this.bucket.file(key).getSignedUrl({
      version: 'v4',
      action: 'write',
      expires: Date.now() + expiresInSeconds * 1000,
      contentType,
    });
    return { url, method: 'PUT', headers };
  }

  async *read(key: string, signal: AbortSignal) {
    try {
      yield* addAbortSignal(
        signal,
        this.bucket.file(key).createReadStream(),
      ) as AsyncIterable<Uint8Array>;
    } catch (error) {
      throw error instanceof ApiError && error.code === 404
        ? new StorageObjectNotFoundError(key, { cause: error })
        : error;
    }
  }

  async write(key: string, bytes: Uint8Array, contentType: string) {
    await this.bucket.file(key).save(bytes, { contentType, resumable: false });
  }

  async delete(key: string) {
    await this.bucket.file(key).delete({ ignoreNotFound: true });
  }

  // No page size: fake-gcs-server caps a page at maxResults but never returns the next page token.
  async *list(prefix: string) {
    let query: GetFilesOptions | undefined = { prefix, autoPaginate: false };
    while (query) {
      const [files, next]: GetFilesResponse = await this.bucket.getFiles(query);
      yield files.flatMap(({ name, metadata }): StoredObject[] =>
        metadata.updated ? [{ key: name, updatedAt: new Date(metadata.updated) }] : [],
      );
      query = next?.pageToken
        ? { prefix, autoPaginate: false, pageToken: next.pageToken }
        : undefined;
    }
  }
}
