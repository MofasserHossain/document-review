import { createIntent, uploadResponse } from '@/lib/uploads';

export function POST(request: Request) {
  return uploadResponse(async () => {
    const input = await request.json();
    return createIntent(
      input?.type,
      input?.filename,
      typeof input?.documentId === 'string' ? input.documentId : undefined,
      input?.size,
    );
  }, 201);
}
