import { z } from 'zod';

import type { FieldType } from '@review/core/evidence';
import { maxPdfBytes } from '@review/core/pdf-limits';

// What the API accepts and what the forms submit. Route handlers and components import the same
// schemas, so the browser shows the errors the server would return.

const decimal = /^-?\d+(\.\d+)?$/;

// A reviewer types text, and an API client may send a JSON number for a numeric field.
const enteredValue = z.preprocess(
  (value) => (typeof value === 'number' ? String(value) : value),
  z
    .string({ error: 'Enter a corrected value.' })
    .trim()
    .min(1, 'Enter a corrected value.')
    .max(2000, 'Keep the value to 2,000 characters.'),
);

const decimalNumber = (message: string) =>
  z
    .string()
    .regex(decimal, message)
    .transform(Number)
    .pipe(z.number({ error: message }));

// A correction is stored in the same form as an extracted value of that type: money as a decimal
// string, dates as YYYY-MM-DD, and numbers and percentage points as JSON numbers.
export function correctionValueSchema(type: FieldType): z.ZodType<string | number, unknown> {
  if (type === 'money') {
    return enteredValue
      .transform((value) => value.replace(/[$,\s]/g, ''))
      .pipe(z.string().regex(decimal, 'Enter an amount such as 1985.00.'));
  }
  if (type === 'date') {
    return enteredValue.pipe(z.iso.date({ error: 'Enter a real date as YYYY-MM-DD.' }));
  }
  if (type === 'number') {
    return enteredValue.pipe(decimalNumber('Enter a number such as 24.'));
  }
  if (type === 'percent') {
    return enteredValue
      .transform((value) => value.replace(/\s*%$/, ''))
      .pipe(decimalNumber('Enter a percentage such as 4.2.'));
  }
  return enteredValue;
}

const note = z
  .string({ error: 'The note must be text.' })
  .trim()
  .max(2000, 'Keep the note to 2,000 characters.')
  .nullish()
  .transform((text) => text || null);

export function correctionFormSchema(type: FieldType) {
  return z.object({ value: correctionValueSchema(type), note });
}

// The value is checked against the field's type once the route knows which field it is.
export const reviewBody = z.discriminatedUnion(
  'decision',
  [
    z.object({ decision: z.literal('approve'), note }),
    z.object({
      decision: z.literal('correct'),
      value: z.union([z.string(), z.number()], { error: 'Enter a corrected value.' }),
      note,
    }),
  ],
  { error: 'Choose approve or correct.' },
);

// Seeded documents have readable IDs such as doc-invoice-001. Every other ID is a UUID.
const documentId = z
  .string({ error: 'Invalid document ID.' })
  .regex(/^[\w-]{1,100}$/, 'Invalid document ID.');
const uuid = (name: string) => z.uuid({ error: `Invalid ${name} ID.` });

export const documentParams = z.object({ id: documentId });
export const fieldParams = z.object({ id: uuid('field') });
export const uploadParams = z.object({ id: uuid('upload') });
export const versionQuery = z.object({ version: uuid('version').optional() });
export const documentListQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(10),
    cursor: documentId.optional(),
    lowerCursor: documentId.optional(),
    upperCursor: documentId.optional(),
  })
  .refine(
    ({ cursor, lowerCursor, upperCursor }) =>
      Number(Boolean(cursor)) + Number(Boolean(lowerCursor)) + Number(Boolean(upperCursor)) <= 1,
    { error: 'Send only one pagination cursor.' },
  );
export const uploadListQuery = z.object({ documentId: documentId.optional() });

export const documentTypeSchema = z.enum(['invoice', 'lease', 'market_report'], {
  error: 'Select Invoice, Lease, or Market report.',
});
export type DocumentType = z.infer<typeof documentTypeSchema>;

const filename = z
  .string({ error: 'Provide a valid filename.' })
  .trim()
  .min(1, 'Provide a valid filename.')
  .max(255, 'Provide a valid filename.');

// The 10 MiB limit is checked after parsing, because an oversized PDF is a 413, not a 400.
const fileSize = z
  .number({ error: 'Provide a valid PDF file size.' })
  .int({ error: 'Provide a valid PDF file size.' })
  .positive({ error: 'Provide a valid PDF file size.' });

// A new document needs a type. A revision takes its document's type, so a type sent with it
// only has to be a known one.
export const uploadIntentBody = z
  .object({
    type: documentTypeSchema.optional(),
    documentId: documentId.optional(),
    filename,
    size: fileSize.optional(),
  })
  .refine((body) => body.documentId !== undefined || body.type !== undefined, {
    path: ['type'],
    error: 'Select Invoice, Lease, or Market report.',
  });
export type UploadIntentRequest = z.output<typeof uploadIntentBody>;

export const finalizeBody = z.object({ uploadId: uuid('upload') });

export const uploadFailureBody = z.object({
  reason: z
    .string({ error: 'Describe why the upload failed.' })
    .trim()
    .transform((reason) => reason.slice(0, 300))
    .optional(),
});

// Multipart uploads. Whether the bytes are a PDF of at most 10 MiB is checked once they are read.
const uploadedFile = z
  .instanceof(File, { error: 'Provide a PDF file.' })
  .refine((file) => file.size > 0, 'Provide a PDF file.')
  .refine((file) => file.name.length <= 255, 'Provide a valid filename.');
export const documentUpload = z.object({ type: documentTypeSchema, file: uploadedFile });
export const revisionUpload = z.object({
  type: documentTypeSchema.optional(),
  file: uploadedFile,
});

// The browser checks the file before asking for an upload URL. The server still checks the bytes.
export const uploadFormSchema = z.object({
  type: documentTypeSchema,
  file: z
    .instanceof(File, { error: 'Choose a PDF file.' })
    .refine(
      (file) => file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'),
      'Choose a PDF file.',
    )
    .refine((file) => file.size > 0, 'The PDF is empty.')
    .refine((file) => file.size <= maxPdfBytes, 'Choose a PDF of up to 10 MiB.'),
});
