import { ApiError } from '@/lib/api-route';

export function extractionConfigError() {
  if (process.env.EXTRACTION_CONFIGURED === '1') {
    return null;
  }
  return 'OpenAI configuration is missing. Set OPENAI_API_KEY in the project’s .env file, then run docker compose up -d web worker and reload this page.';
}

export function requireExtractionConfig() {
  const error = extractionConfigError();
  if (error) {
    throw new ApiError(503, error);
  }
}
