import { extractionConfigError } from '@/lib/extraction-config';

export function GET() {
  return Response.json(
    { error: extractionConfigError() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
