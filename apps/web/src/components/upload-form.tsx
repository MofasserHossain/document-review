'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Dialog } from 'radix-ui';
import { useId, useState, type FormEvent } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select';
import { selectVersion } from '@/hooks/use-selected-version';
import { uploadFormSchema } from '@/lib/schemas';
import { useExtractionConfig, useUploadPdf } from '@/queries/uploads';
import { maxPdfPages } from '@review/core/pdf-limits';

const errorClass = 'text-sm text-red-700';

export function UploadForm({ disabled, documentId }: { disabled?: boolean; documentId?: string }) {
  const uploadPdf = useUploadPdf(documentId);
  const config = useExtractionConfig();
  const configId = useId();
  const configError = config.error
    ? 'Could not check OpenAI configuration. Reload the page to try again.'
    : config.data?.error;
  const uploadDisabled = disabled || uploadPdf.isPending || !config.data || Boolean(configError);
  const typeId = useId();
  const typeErrorId = useId();
  const fileErrorId = useId();
  const [open, setOpen] = useState(false);
  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({ resolver: zodResolver(uploadFormSchema), defaultValues: { type: 'invoice' } });
  const file = useWatch({ control, name: 'file' });

  function submitUpload(event: FormEvent<HTMLFormElement>) {
    void handleSubmit((upload) => {
      if (uploadDisabled) {
        return;
      }
      uploadPdf.mutate(upload, {
        onSuccess: () => {
          if (documentId) {
            selectVersion(undefined);
          }
          setOpen(false);
          reset();
        },
      });
    })(event);
  }

  const title = documentId ? 'Upload revision' : 'Upload PDF';
  if (config.isPending || configError) {
    return (
      <div className="space-y-2">
        <Button disabled aria-describedby={configId}>
          {title}
        </Button>
        {configError ? (
          <p id={configId} role="alert" className={errorClass}>
            {configError}
          </p>
        ) : (
          <output id={configId} className="block text-sm text-muted-foreground">
            Checking OpenAI configuration…
          </output>
        )}
      </div>
    );
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (uploadPdf.isPending) {
          return;
        }
        setOpen(next);
        reset();
        uploadPdf.reset();
      }}
    >
      <Dialog.Trigger asChild>
        <Button variant={documentId ? 'outline' : 'default'} disabled={uploadDisabled}>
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
          <form noValidate className="space-y-4" onSubmit={submitUpload}>
            {!documentId && (
              <div className="space-y-1.5">
                <label htmlFor={typeId} className="text-sm font-medium">
                  Document type
                </label>
                <Controller
                  control={control}
                  name="type"
                  render={({ field }) => (
                    <SelectField
                      id={typeId}
                      value={field.value}
                      onValueChange={field.onChange}
                      className="w-full"
                      options={[
                        { value: 'invoice', label: 'Invoice' },
                        { value: 'lease', label: 'Lease' },
                        { value: 'market_report', label: 'Market report' },
                      ]}
                    />
                  )}
                />
                {errors.type && (
                  <p id={typeErrorId} role="alert" className={errorClass}>
                    {errors.type.message}
                  </p>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              <p className="text-sm font-medium">PDF file</p>
              <label className="relative grid min-h-24 cursor-pointer place-content-center gap-1 rounded-lg border border-dashed bg-muted/40 px-4 py-4 text-center focus-within:ring-2 focus-within:ring-ring hover:bg-muted">
                <Controller
                  control={control}
                  name="file"
                  render={({ field }) => (
                    <input
                      ref={field.ref}
                      name={field.name}
                      onBlur={field.onBlur}
                      onChange={(event) => field.onChange(event.currentTarget.files?.[0])}
                      type="file"
                      accept=".pdf,application/pdf"
                      aria-label="PDF file"
                      aria-invalid={Boolean(errors.file)}
                      aria-describedby={errors.file ? fileErrorId : undefined}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  )}
                />
                <span className="text-sm font-medium break-all">
                  {file?.name || 'Choose a PDF'}
                </span>
                {file && <span className="text-xs text-muted-foreground">Click to replace</span>}
              </label>
              {errors.file && (
                <p id={fileErrorId} role="alert" className={errorClass}>
                  {errors.file.message}
                </p>
              )}
            </div>
            {uploadPdf.error && (
              <p role="alert" className={errorClass}>
                {uploadPdf.error.message}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t pt-4">
              <Dialog.Close asChild>
                <Button type="button" variant="outline" disabled={uploadPdf.isPending}>
                  Cancel
                </Button>
              </Dialog.Close>
              <Button disabled={uploadDisabled}>{title}</Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
