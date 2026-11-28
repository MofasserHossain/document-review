import { createHash, randomUUID } from 'node:crypto';

import { requireExtractionConfig } from '@/lib/extraction-config';
import { db } from '@review/core/db';
import { maxPdfBytes } from '@review/core/pdf-limits';
import { getStorage, PdfTooLargeError, StorageObjectNotFoundError } from '@review/core/storage';

import { ApiError, parseInput, readForm, readJson } from './api-route.ts';
import { publicUpload } from './api-status.ts';
import {
  documentTypeSchema,
  documentUpload,
  finalizeBody,
  revisionUpload,
  type DocumentType,
  type UploadIntentRequest,
} from './schemas.ts';

function validatePdf(bytes: Buffer) {
  if (bytes.length > maxPdfBytes) {
    throw new ApiError(413, 'PDF exceeds 10 MiB.');
  }
  if (bytes.subarray(0, 5).toString() !== '%PDF-') {
    throw new ApiError(422, 'The file has no PDF header.');
  }
}

// A revision takes its document's type. The request schemas require a type for a new document.
async function resolveType(type: DocumentType | undefined, targetId?: string) {
  if (targetId) {
    const parent = await db.document.findUnique({ where: { id: targetId } });
    if (!parent) {
      throw new ApiError(404, 'Document not found.');
    }
    return documentTypeSchema.parse(parent.type);
  }
  if (!type) {
    throw new ApiError(400, 'Select Invoice, Lease, or Market report.');
  }
  return type;
}

const uploadLifetimeSeconds = 300;
const uploadExpiry = () => new Date(Date.now() + uploadLifetimeSeconds * 1000);

// Only an upload still in progress can fail. A completed or already failed upload keeps its state.
export async function failUpload(id: string, reason: string) {
  const failed = await db.uploadDocument.updateMany({
    where: { id, status: 'UPLOADING' },
    data: { status: 'FAILED', failure: reason.slice(0, 300) },
  });
  return failed.count > 0;
}

// A rejected upload keeps its reason so the reviewer can see why no version appeared.
async function recordingFailure<T>(uploadId: string, action: () => Promise<T>) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof ApiError) {
      await failUpload(uploadId, error.message);
    }
    throw error;
  }
}

function uploadKey(request: Request) {
  const key = request.headers.get('idempotency-key');
  if (key !== null && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key)) {
    throw new ApiError(400, 'Idempotency-Key must be a UUID.');
  }
  return key?.toLowerCase() ?? null;
}

export async function createIntent(
  { type, documentId, filename, size }: UploadIntentRequest,
  request: Request,
) {
  if (size !== undefined && size > maxPdfBytes) {
    throw new ApiError(413, 'PDF exceeds 10 MiB.');
  }
  requireExtractionConfig();
  const key = uploadKey(request);
  const id = key ?? randomUUID();
  const stagingKey = `staging/${id}`;
  const resolved = await resolveType(type, documentId);
  const requestHash = key
    ? createHash('sha256')
        .update(JSON.stringify(['signed', documentId ?? null, resolved, filename, size ?? null]))
        .digest('hex')
    : null;
  await db.uploadDocument.createMany({
    data: {
      id,
      type: resolved,
      filename,
      targetId: documentId,
      stagingKey,
      size,
      expiresAt: uploadExpiry(),
      requestHash,
    },
    skipDuplicates: true,
  });
  const upload = await db.uploadDocument.findUniqueOrThrow({
    where: { id },
    include: { version: true },
  });
  if (upload.requestHash !== requestHash || upload.stagingKey !== stagingKey) {
    throw new ApiError(409, 'This upload key belongs to a different submission.');
  }
  if (upload.version) {
    return { uploadId: id, url: null };
  }
  const secondsLeft = Math.floor((upload.expiresAt.getTime() - Date.now()) / 1000);
  if (upload.status !== 'UPLOADING' || secondsLeft <= 0) {
    throw new ApiError(410, upload.failure ?? 'Upload expired.');
  }
  return { uploadId: id, ...(await getStorage().signUpload(stagingKey, secondsLeft)) };
}

export async function acceptUpload(request: Request, targetId?: string) {
  const multipart = request.headers.get('content-type')?.includes('multipart/form-data');
  if (multipart) {
    requireExtractionConfig();
    const contentLength = Number(request.headers.get('content-length'));
    if (contentLength > maxPdfBytes + 65536) {
      throw new ApiError(413, 'PDF exceeds 10 MiB.');
    }
    const form = await readForm(request);
    const fields = { type: form.get('type') ?? undefined, file: form.get('file') ?? undefined };
    // A revision's type comes from its document, so a submitted type is ignored.
    const { file, type: requested } = targetId
      ? { ...parseInput(revisionUpload, fields), type: undefined }
      : parseInput(documentUpload, fields);
    const filename = file.name.trim() || 'upload.pdf';
    const type = await resolveType(requested, targetId);
    const key = uploadKey(request);
    if (file.size > maxPdfBytes) {
      throw new ApiError(413, 'PDF exceeds 10 MiB.');
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const data = { type, filename, targetId, size: file.size, expiresAt: uploadExpiry() };
    if (key === null) {
      const upload = await db.uploadDocument.create({ data });
      return recordingFailure(upload.id, async () =>
        publicUpload(await acceptPdf(bytes, filename, type, targetId, upload.id)),
      );
    }

    const id = key;
    const requestHash = createHash('sha256')
      .update(JSON.stringify([targetId ?? null, type, filename]))
      .update(bytes)
      .digest('hex');
    await db.uploadDocument.createMany({
      data: { ...data, id, requestHash },
      skipDuplicates: true,
    });
    const upload = await db.uploadDocument.findUniqueOrThrow({
      where: { id },
      include: { version: true },
    });
    if (upload.requestHash !== requestHash) {
      throw new ApiError(409, 'This upload key belongs to a different submission.');
    }
    if (upload.version) {
      return publicUpload(upload.version);
    }
    return recordingFailure(id, async () =>
      publicUpload(await acceptPdf(bytes, filename, type, targetId, id)),
    );
  }

  const { uploadId } = parseInput(finalizeBody, await readJson(request));
  const intent = await db.uploadDocument.findUnique({
    where: { id: uploadId },
    include: { version: true },
  });
  if (!intent?.stagingKey || intent.targetId !== (targetId ?? null)) {
    throw new ApiError(404, 'Upload not found.');
  }
  if (intent.version) {
    return publicUpload(intent.version);
  }
  if (intent.status === 'FAILED') {
    throw new ApiError(410, intent.failure ?? 'This upload failed.');
  }
  requireExtractionConfig();
  const stagingKey = intent.stagingKey;
  let accepted;
  try {
    accepted = await recordingFailure(intent.id, async () => {
      if (intent.expiresAt <= new Date()) {
        throw new ApiError(410, 'Upload expired.');
      }
      return acceptPdf(
        await readStaged(stagingKey),
        intent.filename,
        intent.type,
        targetId,
        intent.id,
      );
    });
  } catch (error) {
    // A concurrent finalize may have accepted the upload and removed its staged copy.
    const winner = await db.documentVersion.findUnique({ where: { uploadIntentId: intent.id } });
    if (winner) {
      return publicUpload(winner);
    }
    throw error;
  }
  await getStorage()
    .deleteObject(stagingKey)
    .catch((error) => console.error('Staging cleanup failed', error));
  return publicUpload(accepted);
}

async function readStaged(stagingKey: string) {
  try {
    return await getStorage().readPdf(stagingKey);
  } catch (error) {
    if (error instanceof StorageObjectNotFoundError) {
      throw new ApiError(409, 'Upload the PDF before finalizing.');
    }
    if (error instanceof PdfTooLargeError) {
      throw new ApiError(413, error.message);
    }
    throw error;
  }
}

async function acceptPdf(
  bytes: Buffer,
  filename: string,
  type: string,
  targetId?: string,
  uploadIntentId?: string,
) {
  validatePdf(bytes);
  const objectKey = `pdf/${randomUUID()}.pdf`;
  await getStorage().savePdf(objectKey, bytes);

  try {
    const accepted = await db.$transaction(async (tx) => {
      if (uploadIntentId) {
        await tx.$queryRaw`SELECT id FROM "UploadDocument" WHERE id = ${uploadIntentId} FOR UPDATE`;
        const accepted = await tx.documentVersion.findUnique({ where: { uploadIntentId } });
        if (accepted) {
          return accepted;
        }
        // The client or the expiry sweep may have failed this upload after the checks above.
        const upload = await tx.uploadDocument.findUniqueOrThrow({
          where: { id: uploadIntentId },
          select: { status: true, failure: true, expiresAt: true },
        });
        if (upload.status === 'FAILED') {
          throw new ApiError(410, upload.failure ?? 'This upload failed.');
        }
        if (upload.expiresAt.getTime() + 30_000 <= Date.now()) {
          throw new ApiError(410, 'Upload expired.');
        }
      }
      let documentId = targetId;
      let number = 1;
      if (documentId) {
        const parent = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM "Document" WHERE id = ${documentId} FOR UPDATE`;
        if (!parent.length) {
          throw new ApiError(404, 'Document not found.');
        }
        const previous = await tx.documentVersion.findFirst({
          where: { documentId },
          orderBy: { number: 'desc' },
        });
        if (previous?.status === 'QUEUED' || previous?.status === 'EXTRACTING') {
          throw new ApiError(409, 'Wait for the current extraction to finish.');
        }
        number = (previous?.number ?? 0) + 1;
      } else {
        const document = await tx.document.create({ data: { type, title: filename } });
        documentId = document.id;
      }
      const version = await tx.documentVersion.create({
        data: { documentId, number, filename, objectKey, uploadIntentId },
      });
      if (uploadIntentId) {
        await tx.uploadDocument.update({
          where: { id: uploadIntentId },
          data: { status: 'COMPLETED' },
        });
      }
      return version;
    });
    if (accepted.objectKey !== objectKey) {
      await getStorage()
        .deleteObject(objectKey)
        .catch((error) => console.error('Object cleanup failed', error));
    }
    return accepted;
  } catch (error) {
    if (error instanceof ApiError) {
      await getStorage()
        .deleteObject(objectKey)
        .catch((cleanupError) => console.error('Object cleanup failed', cleanupError));
    }
    throw error;
  }
}
