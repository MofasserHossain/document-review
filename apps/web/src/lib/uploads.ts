import { randomUUID } from 'node:crypto';

import { db } from '@review/core/db';
import { maxPdfBytes } from '@review/core/pdf-limits';
import { deleteObject, readPdf, savePdf, signUpload } from '@review/core/storage';

import { publicVersion } from './api-status.ts';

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

export async function createIntent(
  type: unknown,
  filename: unknown,
  targetId?: string,
  size?: unknown,
) {
  if (typeof filename !== 'string' || !filename.trim() || filename.length > 255) {
    throw new UploadError(400, 'Provide a valid filename.');
  }
  if (size !== undefined) {
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0) {
      throw new UploadError(400, 'Provide a valid PDF file size.');
    }
    if (size > maxPdfBytes) {
      throw new UploadError(413, 'PDF exceeds 10 MiB.');
    }
  }
  const expiresIn = 300;
  const intent = await db.uploadDocument.create({
    data: {
      type: await resolveType(type, targetId),
      filename,
      targetId,
      expiresAt: new Date(Date.now() + expiresIn * 1000),
    },
  });
  return { uploadId: intent.id, url: await signUpload(`staging/${intent.id}`, expiresIn) };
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
    if (file.size > maxPdfBytes) {
      throw new UploadError(413, 'PDF exceeds 10 MiB.');
    }
    return publicVersion(
      await acceptPdf(
        Buffer.from(await file.arrayBuffer()),
        file.name,
        await resolveType(form.get('type'), targetId),
        targetId,
      ),
    );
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
    return publicVersion(intent.version);
  }
  if (intent.expiresAt <= new Date()) {
    throw new UploadError(410, 'Upload expired.');
  }
  let bytes: Buffer;
  try {
    bytes = await readPdf(`staging/${intent.id}`);
  } catch (error) {
    if (error instanceof Error && error.name === 'NoSuchKey') {
      throw new UploadError(409, 'Upload the PDF before finalizing.');
    }
    if (error instanceof Error && error.message === 'PDF exceeds 10 MiB.') {
      throw new UploadError(413, error.message);
    }
    throw error;
  }
  return publicVersion(await acceptPdf(bytes, intent.filename, intent.type, targetId, intent.id));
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
