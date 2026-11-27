import { acceptUpload, uploadResponse } from '@/lib/uploads';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return uploadResponse(() => acceptUpload(request, id), 202);
}
