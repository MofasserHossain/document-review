import { createOpenAI } from '@ai-sdk/openai';
import { generateText, Output } from 'ai';
import type { z } from 'zod';

import type { buildExtractionPrompt } from './prompt.ts';
import { extractionResponseSchema } from './schema.ts';

export async function extractWithModel({
  apiKey,
  baseURL,
  model,
  prompt,
  fieldKeys,
  recordResponse,
  fetchResponse = fetch,
}: {
  apiKey: string;
  baseURL?: string;
  model: string;
  prompt: ReturnType<typeof buildExtractionPrompt>;
  fieldKeys: string[];
  recordResponse: (body: string) => Promise<void>;
  fetchResponse?: typeof fetch;
}): Promise<z.infer<ReturnType<typeof extractionResponseSchema>>['fields']> {
  const provider = createOpenAI({
    apiKey,
    baseURL: compatibleBaseURL(baseURL),
    fetch: async (input, init) => {
      const response = await fetchResponse(input, init);
      await recordResponse(await response.clone().text());
      return response;
    },
  });

  const [system, user] = prompt.messages;
  const { output } = await generateText({
    model: provider.chat(model),
    system: system.content,
    prompt: user.content,
    output: Output.object({
      name: 'document_fields',
      schema: extractionResponseSchema(fieldKeys),
    }),
    maxOutputTokens: 4096,
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(60000),
  });
  return output.fields;
}

function compatibleBaseURL(value: string | undefined) {
  if (!value?.trim()) {
    return undefined;
  }
  const url = new URL(value);
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = path.endsWith('/v1') ? path : `${path}/v1`;
  return url.href;
}
