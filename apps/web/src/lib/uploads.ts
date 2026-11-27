import { randomUUID } from 'node:crypto';

import { db } from '@review/core/db';
import { maxPdfBytes } from '@review/core/pdf-limits';
import { deleteObject, readPdf, savePdf, signUpload } from '@review/core/storage';

import { publicUpload } from './api-status.ts';

export class UploadError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function validateType(type: unknown) {
  if (type !== 'invoice' && type !== 'lease' && type !== 'market_report') {
    throw new UploadError(400, 'Select Invoice, Lease, or Market report.');
  }
  return type;
}

function validatePdf(bytes: Buffer) {
  if (bytes.length > maxPdfBytes) {
    throw new UploadError(413, 'PDF exceeds 10 MiB.');
  }
  if (bytes.subarray(0, 5).toString() !== '%PDF-') {
    throw new UploadError(422, 'The file has no PDF header.');
  }
}

async function resolveType(type: unknown, targetId?: string) {
  if (!targetId) {
    return validateType(type);
  }
  const parent = await db.document.findUnique({ where: { id: targetId } });
  if (!parent) {
    throw new UploadError(404, 'Document not found.');
  }
  return validateType(parent.type);
}

function validateFilename(filename: unknown) {
  if (typeof filename !== 'string' || !filename.trim() || filename.length > 255) {
    throw new UploadError(400, 'Provide a valid filename.');
  }
  return filename;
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
    if (error instanceof UploadError) {
      await failUpload(uploadId, error.message);
    }
    throw error;
  }
}

export async function createIntent(
  type: unknown,
  filename: unknown,
  targetId?: string,
  size?: unknown,
) {
  const name = validateFilename(filename);
  if (size !== undefined) {
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0) {
      throw new UploadError(400, 'Provide a valid PDF file size.');
    }
    if (size > maxPdfBytes) {
      throw new UploadError(413, 'PDF exceeds 10 MiB.');
    }
  }
  const id = randomUUID();
  const stagingKey = `staging/${id}`;
  await db.uploadDocument.create({
    data: {
      id,
      type: await resolveType(type, targetId),
      filename: name,
      targetId,
      stagingKey,
      size: typeof size === 'number' ? size : undefined,
      expiresAt: uploadExpiry(),
    },
  });
  return { uploadId: id, url: await signUpload(stagingKey, uploadLifetimeSeconds) };
}

export async function acceptUpload(request: Request, targetId?: string) {
  const multipart = request.headers.get('content-type')?.includes('multipart/form-data');
  if (multipart) {
    const contentLength = Number(request.headers.get('content-length'));
    if (contentLength > maxPdfBytes + 65536) {
      throw new UploadError(413, 'PDF exceeds 10 MiB.');
    }
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File) || !file.size) {
      throw new UploadError(400, 'Provide a PDF file.');
    }
    const filename = validateFilename(file.name || 'upload.pdf');
    const type = await resolveType(form.get('type'), targetId);
    const upload = await db.uploadDocument.create({
      data: { type, filename, targetId, size: file.size, expiresAt: uploadExpiry() },
    });
    return recordingFailure(upload.id, async () => {
      if (file.size > maxPdfBytes) {
        throw new UploadError(413, 'PDF exceeds 10 MiB.');
      }
      const bytes = Buffer.from(await file.arrayBuffer());
      return publicUpload(await acceptPdf(bytes, filename, type, targetId, upload.id));
    });
  }

  const body = await request.json();
  if (typeof body?.uploadId !== 'string') {
    throw new UploadError(400, 'Provide an upload ID.');
  }
  const intent = await db.uploadDocument.findUnique({
    where: { id: body.uploadId },
    include: { version: true },
  });
  if (!intent || intent.targetId !== (targetId ?? null)) {
    throw new UploadError(404, 'Upload not found.');
  }
  if (intent.version) {
    return publicUpload(intent.version);
  }
  if (intent.status === 'FAILED') {
    throw new UploadError(410, intent.failure ?? 'This upload failed.');
  }
  const stagingKey = intent.stagingKey ?? `staging/${intent.id}`;
  let accepted;
  try {
    accepted = await recordingFailure(intent.id, async () => {
      if (intent.expiresAt <= new Date()) {
        throw new UploadError(410, 'Upload expired.');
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
  await deleteObject(stagingKey).catch((error) => console.error('Staging cleanup failed', error));
  return publicUpload(accepted);
}

async function readStaged(stagingKey: string) {
  try {
    return await readPdf(stagingKey);
  } catch (error) {
    if (error instanceof Error && error.name === 'NoSuchKey') {
      throw new UploadError(409, 'Upload the PDF before finalizing.');
    }
    if (error instanceof Error && error.message === 'PDF exceeds 10 MiB.') {
      throw new UploadError(413, error.message);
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
  await savePdf(objectKey, bytes);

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
          select: { status: true, failure: true },
        });
        if (upload.status === 'FAILED') {
          throw new UploadError(410, upload.failure ?? 'This upload failed.');
        }
      }
      let documentId = targetId;
      let number = 1;
      if (documentId) {
        const parent = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM "Document" WHERE id = ${documentId} FOR UPDATE`;
        if (!parent.length) {
          throw new UploadError(404, 'Document not found.');
        }
        const previous = await tx.documentVersion.findFirst({
          where: { documentId },
          orderBy: { number: 'desc' },
        });
        if (previous?.status === 'QUEUED' || previous?.status === 'EXTRACTING') {
          throw new UploadError(409, 'Wait for the current extraction to finish.');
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
      await deleteObject(objectKey).catch((error) => console.error('Object cleanup failed', error));
    }
    return accepted;
  } catch (error) {
    if (error instanceof UploadError) {
      await deleteObject(objectKey).catch((cleanupError) =>
        console.error('Object cleanup failed', cleanupError),
      );
    }
    throw error;
  }
}

export async function uploadResponse(action: () => Promise<unknown>, status: number) {
  try {
    return Response.json(await action(), { status });
  } catch (error) {
    if (error instanceof UploadError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof SyntaxError) {
      return Response.json({ error: 'Invalid request body.' }, { status: 400 });
    }
    console.error(error);
    return Response.json({ error: 'The upload could not be processed.' }, { status: 500 });
  }
}
