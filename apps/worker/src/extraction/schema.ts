import { z } from 'zod';

const fieldDefinition = z.strictObject({
  field: z.string().regex(/^[a-z][a-z0-9_]*$/),
  type: z.enum(['string', 'date', 'money', 'number', 'percent']),
});

const fieldDefinitions = z
  .array(fieldDefinition)
  .min(1)
  .refine(
    (fields) => new Set(fields.map(({ field }) => field)).size === fields.length,
    'Expected fields must be unique.',
  );

const documentType = z.enum(['invoice', 'lease', 'market_report']);

export const extractionDefinitionsSchema = z.strictObject({
  invoice: fieldDefinitions,
  lease: fieldDefinitions,
  market_report: fieldDefinitions,
});

export const extractionRequestSchema = z.strictObject({
  documentType,
  expectedFields: fieldDefinitions,
  documentText: z.string().refine((text) => text.trim().length > 0, 'PDF text is empty.'),
});

export function extractionResponseSchema(fieldKeys: string[]) {
  return z.strictObject({
    fields: z.array(
      z.strictObject({
        field: z.enum(fieldKeys),
        value: z.union([z.string(), z.number(), z.null()]),
        evidence: z.string().nullable(),
        gapReason: z.string().nullable(),
      }),
    ),
  });
}
