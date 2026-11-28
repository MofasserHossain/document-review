import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  paginateListObjectsV2,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import { maxPdfBytes } from './pdf-limits.ts';
const contentType = 'application/pdf';
const bucket = process.env.S3_BUCKET ?? 'documents';

function storageClient(endpoint: string | undefined) {
  return new S3Client({
    region: process.env.AWS_REGION ?? 'us-east-1',
    endpoint,
    ...(endpoint ? { forcePathStyle: true } : {}),
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    // An unresponsive bucket must fail the request rather than hold an extraction lease.
    requestHandler: { connectionTimeout: 5000, requestTimeout: 30000 },
  });
}

const storage = storageClient(process.env.S3_ENDPOINT);
const browserStorage = storageClient(process.env.S3_PUBLIC_ENDPOINT ?? process.env.S3_ENDPOINT);

export function signUpload(key: string, expiresIn: number) {
  return getSignedUrl(
    browserStorage,
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
    }),
    { expiresIn, signableHeaders: new Set(['content-type']) },
  );
}

export async function readPdf(key: string, signal?: AbortSignal) {
  const object = await storage.send(new GetObjectCommand({ Bucket: bucket, Key: key }), {
    abortSignal: signal,
  });
  if (!object.Body) {
    throw new Error('PDF object has no content.');
  }
  const stream = object.Body.transformToWebStream().getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await stream.read();
      if (done) {
        break;
      }
      bytes += value.length;
      if (bytes > maxPdfBytes) {
        throw new Error('PDF exceeds 10 MiB.');
      }
      chunks.push(value);
    }
  } finally {
    await stream.cancel();
  }
  return Buffer.concat(chunks, bytes);
}

export async function savePdf(key: string, bytes: Uint8Array) {
  await storage.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: bytes,
      ContentType: contentType,
    }),
  );
}

export async function ensureBucket() {
  const { CreateBucketCommand, HeadBucketCommand } = await import('@aws-sdk/client-s3');
  try {
    await storage.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch (error) {
    if (!(error instanceof Error) || !['NotFound', 'NoSuchBucket'].includes(error.name)) {
      throw error;
    }
    await storage.send(new CreateBucketCommand({ Bucket: bucket }));
  }
}

export async function deleteObject(key: string) {
  await storage.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

export async function* oldPdfObjectPages(before: Date) {
  const pages = paginateListObjectsV2({ client: storage }, { Bucket: bucket, Prefix: 'pdf/' });
  for await (const page of pages) {
    const keys = (page.Contents ?? []).flatMap(({ Key, LastModified }) =>
      Key && LastModified && LastModified < before ? [Key] : [],
    );
    if (keys.length) {
      yield keys;
    }
  }
}
