'use client';

import { Dialog } from 'radix-ui';
import { useId, useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select';
import { request } from '@/lib/review-client';
import { maxPdfBytes, maxPdfPages } from '@review/core/pdf-limits';

export function UploadForm({
  documentId,
  disabled,
  onUploaded,
}: {
  documentId?: string;
  disabled?: boolean;
  onUploaded: (documentId: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [documentType, setDocumentType] = useState('invoice');
  const [filename, setFilename] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get('file');
    if (!(file instanceof File) || !file.size || file.size > maxPdfBytes) {
      setError('Choose a PDF of up to 10 MiB.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const intent = await request<{ uploadId: string; url: string }>('/api/upload-intents', {
        type: documentId ? undefined : documentType,
        filename: file.name,
        size: file.size,
        documentId,
      });
      const response = await fetch(intent.url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: file,
      });
      if (!response.ok) {
        throw new Error('The PDF upload failed.');
      }
      const result = await request<{ documentId: string }>(
        documentId ? `/api/documents/${documentId}/versions` : '/api/documents',
        { uploadId: intent.uploadId },
      );
      form.reset();
      setOpen(false);
      onUploaded(result.documentId);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The upload failed.');
    } finally {
      setBusy(false);
    }
  }

  const title = documentId ? 'Upload revision' : 'Upload PDF';
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setOpen(next);
          setFilename('');
          setDocumentType('invoice');
          setError('');
        }
      }}
    >
      <Dialog.Trigger asChild>
        <Button variant={documentId ? 'outline' : 'default'} disabled={disabled}>
          {title}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-1/2 space-y-5 rounded-xl border bg-white p-6 shadow-xl">
          <div className="space-y-1">
            <Dialog.Title className="text-lg font-semibold tracking-tight">{title}</Dialog.Title>
            <Dialog.Description className="text-sm text-muted-foreground">
              Select a text-based PDF up to 10 MiB and {maxPdfPages} pages.
            </Dialog.Description>
          </div>
          <form onSubmit={upload} className="space-y-4">
            {!documentId && (
              <div className="space-y-1.5">
                <label htmlFor={id} className="text-sm font-medium">
                  Document type
                </label>
                <SelectField
                  id={id}
                  value={documentType}
                  onValueChange={setDocumentType}
                  className="w-full"
                  options={[
                    { value: 'invoice', label: 'Invoice' },
                    { value: 'lease', label: 'Lease' },
                    { value: 'market_report', label: 'Market report' },
                  ]}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <p className="text-sm font-medium">PDF file</p>
              <label className="relative grid min-h-24 cursor-pointer place-content-center gap-1 rounded-lg border border-dashed bg-muted/40 px-4 py-4 text-center focus-within:ring-2 focus-within:ring-ring hover:bg-muted">
                <input
                  name="file"
                  type="file"
                  accept=".pdf,application/pdf"
                  required
                  aria-label="PDF file"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  onChange={(event) => setFilename(event.currentTarget.files?.[0]?.name ?? '')}
                />
                <span className="text-sm font-medium break-all">{filename || 'Choose a PDF'}</span>
                {filename && (
                  <span className="text-xs text-muted-foreground">Click to replace</span>
                )}
              </label>
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t pt-4">
              <Dialog.Close asChild>
                <Button type="button" variant="outline" disabled={busy}>
                  Cancel
                </Button>
              </Dialog.Close>
              <Button disabled={busy || disabled}>{busy ? 'Uploading…' : title}</Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
