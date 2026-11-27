import { failUpload, uploadResponse, UploadError } from '@/lib/uploads';
import { db } from '@review/core/db';
import { deleteObject } from '@review/core/storage';

// The browser reports a transfer it could not finish, including through sendBeacon on page close.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return uploadResponse(async () => {
    const body: unknown = await request.json().catch(() => null);
    const reason =
      body && typeof body === 'object' && 'reason' in body && typeof body.reason === 'string'
        ? body.reason.trim()
        : '';
    const upload = await db.uploadDocument.findUnique({
      where: { id },
      select: { status: true, stagingKey: true },
    });
    if (!upload) {
      throw new UploadError(404, 'Upload not found.');
    }
    if (upload.status === 'COMPLETED') {
      throw new UploadError(409, 'The upload was already accepted.');
    }
    if (await failUpload(id, reason || 'The upload did not finish.')) {
      if (upload.stagingKey) {
        await deleteObject(upload.stagingKey).catch((error) =>
          console.error('Staging cleanup failed', error),
        );
      }
    }
    return { status: 'failed' };
  }, 200);
}
