import { parseInput, respond } from '@/lib/api-route';
import { documentParams } from '@/lib/schemas';
import { acceptUpload } from '@/lib/uploads';

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { id } = parseInput(documentParams, await params);
    return acceptUpload(request, id);
  }, 202);
}
