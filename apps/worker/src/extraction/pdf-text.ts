import { maxPdfPages } from '@review/core/pdf-limits';

export const pdfParseTimeoutMs = 15000;
export const maxExtractionTextBytes = 1024 * 1024;

export function pdfTextPages(documentText: string) {
  const pages = documentText.split('\f');
  if (pages.length > 1 && pages.at(-1) === '') {
    pages.pop();
  }
  return pages;
}

export function validateParsedPdfText(documentText: string) {
  if (!documentText.trim()) {
    throw new Error('The PDF has no readable text.');
  }
  if (Buffer.byteLength(documentText) > maxExtractionTextBytes) {
    throw new Error('The PDF text exceeds the 1 MiB extraction limit.');
  }
  if (pdfTextPages(documentText).length > maxPdfPages) {
    throw new Error(`The PDF exceeds the ${maxPdfPages}-page extraction limit.`);
  }
  return documentText;
}

export function isPdfOutputLimit(error: unknown) {
  return (
    error instanceof Error && 'code' in error && error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
  );
}
