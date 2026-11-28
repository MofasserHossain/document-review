import { ApiError, parseInput, readJson, respond } from '@/lib/api-route';
import { uploadFailureBody, uploadParams } from '@/lib/schemas';
import { failUpload } from '@/lib/uploads';
import { db } from '@review/core/db';
import { getStorage } from '@review/core/storage';

// The browser reports a transfer it could not finish, including through sendBeacon on page close.
export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { id } = parseInput(uploadParams, await params);
    const { reason } = parseInput(uploadFailureBody, await readJson(request));
    const upload = await db.uploadDocument.findUnique({
      where: { id },
      select: { status: true, stagingKey: true },
    });
    if (!upload) {
      throw new ApiError(404, 'Upload not found.');
    }
    if (upload.status === 'COMPLETED') {
      throw new ApiError(409, 'The upload was already accepted.');
    }
    if (await failUpload(id, reason || 'The upload did not finish.')) {
      if (upload.stagingKey) {
        await getStorage()
          .deleteObject(upload.stagingKey)
          .catch((error) => console.error('Staging cleanup failed', error));
      }
    }
    return { status: 'failed' };
  });
}
