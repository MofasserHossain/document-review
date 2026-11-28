import { ApiError } from '@/lib/api-route';

export function requireExtractionConfig() {
  if (process.env.EXTRACTION_CONFIGURED !== '1') {
    throw new ApiError(
      503,
      'OpenAI configuration is missing. Set OPENAI_API_KEY in the project’s .env file, then run docker compose up -d web worker and reload this page.',
    );
  }
}
