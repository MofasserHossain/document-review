import { z } from 'zod';

import type { FieldType } from '@review/core/evidence';

import definitionsFile from '../../../../fixtures/expected-fields.json' with { type: 'json' };

import { documentTypeSchema } from './schemas.ts';

// The worker extracts from the same definitions, so a correction is checked against the type the
// model was asked for.
const definitions = z
  .record(
    documentTypeSchema,
    z.array(
      z.object({
        field: z.string(),
        type: z.enum(['string', 'date', 'money', 'number', 'percent']),
      }),
    ),
  )
  .parse(definitionsFile);

export function fieldTypeOf(documentType: string, field: string): FieldType {
  const type = documentTypeSchema.safeParse(documentType);
  const definition = type.success
    ? definitions[type.data].find((candidate) => candidate.field === field)
    : undefined;
  return definition?.type ?? 'string';
}
