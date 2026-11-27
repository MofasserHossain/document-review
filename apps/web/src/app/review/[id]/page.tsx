'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useId, useState } from 'react';

import { ExtractionStatus } from '@/components/extraction-status';
import { ReviewStatus } from '@/components/review-status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select';
import { UploadCards } from '@/components/upload-cards';
import { UploadForm } from '@/components/upload-form';
import { inputClass, isExtracting, request, type Detail } from '@/lib/review-client';
import { useUploads, type UploadIntent } from '@/lib/use-uploads';

export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  const [selectedVersion, setSelectedVersion] = useState('');
  const [detail, setDetail] = useState<Detail>();
  const [intents, setIntents] = useState<UploadIntent[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<string>();
  const [saving, setSaving] = useState(false);
  const versionControlId = useId();
  const { uploads, start, dismiss } = useUploads({
    documentId: id,
    onAccepted: () => {
      setSelectedVersion('');
      setError('');
      setEditing(undefined);
      setRefreshKey((key) => key + 1);
    },
  });

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const query = selectedVersion ? `?version=${encodeURIComponent(selectedVersion)}` : '';
        const [result, pending] = await Promise.all([
          request<Detail>(`/api/documents/${id}${query}`),
          request<UploadIntent[]>(`/api/upload-intents?documentId=${encodeURIComponent(id)}`),
        ]);
        if (!cancelled) {
          setDetail(result);
          setIntents(pending);
          if (
            isExtracting(result.currentVersion.status) ||
            isExtracting(result.selectedVersion.status) ||
            pending.some((intent) => intent.status === 'uploading')
          ) {
            timer = setTimeout(() => void refresh(), 2000);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setError(error instanceof Error ? error.message : 'Could not load the document.');
        }
      }
    }
    void refresh();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, selectedVersion, refreshKey]);

  async function dismissCard(card: { key: string; uploadId?: string }) {
    try {
      await dismiss(card);
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The upload could not be dismissed.');
    }
  }

  async function mutate(url: string, data: unknown) {
    setSaving(true);
    setError('');
    try {
      await request(url, data);
      setEditing(undefined);
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Request failed.');
    } finally {
      setSaving(false);
    }
  }

  const version = detail?.selectedVersion;
  const readOnly = Boolean(detail && version && version.id !== detail.currentVersion.id);
  const pdf = version ? `/api/documents/${id}/pdf?version=${version.id}` : '';
  return (
    <main className="w-full space-y-5 px-4 py-6 sm:px-8 2xl:px-10">
      <Link href="/" className="text-sm font-medium text-primary hover:underline">
        ← All documents
      </Link>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {!detail && !error && (
        <output className="block text-sm text-muted-foreground">Loading document…</output>
      )}
      {detail && version && (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
            <div className="min-w-0 space-y-2">
              <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">
                {detail.title}
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <ExtractionStatus status={version.status} />
                {version.status === 'extracted' && <ReviewStatus progress={version.progress} />}
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div className="grid gap-1 text-sm font-medium">
                <label htmlFor={versionControlId}>Version</label>
                <SelectField
                  id={versionControlId}
                  value={version.id}
                  onValueChange={(value) => {
                    setSelectedVersion(value);
                    setEditing(undefined);
                    setError('');
                  }}
                  options={detail.versions.map((item) => ({
                    value: item.id,
                    label: `Version ${item.number}${item.id === detail.currentVersion.id ? ' (current)' : ''}`,
                  }))}
                />
              </div>
              <UploadForm
                documentId={id}
                disabled={isExtracting(detail.currentVersion.status)}
                onStart={(file, type) => void start(file, type)}
              />
            </div>
          </header>
          <UploadCards
            local={uploads}
            remote={intents}
            onDismiss={(card) => void dismissCard(card)}
          />
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(21rem,2fr)_minmax(0,3fr)]">
            <section className="min-w-0 space-y-3" aria-label="Extracted fields">
              <h2 className="text-lg font-semibold">Extracted fields</h2>
              {version.status === 'extracted' && (
                <p className="text-sm text-muted-foreground">
                  {version.progress.pending} pending · {version.progress.approved} approved ·{' '}
                  {version.progress.corrected} corrected · {version.progress.carriedOver} carried
                  over
                </p>
              )}
              {readOnly && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  Version {version.number} is read-only. Review version{' '}
                  {detail.currentVersion.number}, the current version.
                </p>
              )}
              {isExtracting(version.status) && (
                <output className="block rounded-xl border bg-white p-4 text-sm">
                  Extraction is in progress.
                </output>
              )}
              {version.failure && (
                <div className="space-y-3 rounded-xl border bg-white p-4">
                  <p className="text-sm text-red-800">{version.failure}</p>
                  {version.id === detail.currentVersion.id && (
                    <Button
                      disabled={saving}
                      onClick={() => void mutate(`/api/documents/${id}/retry`, {})}
                    >
                      Retry extraction
                    </Button>
                  )}
                </div>
              )}
              {version.values.map((field) => {
                const reviewUrl = `/api/values/${field.id}/review`;
                return (
                  <article key={field.id} className="space-y-3 rounded-lg border bg-white p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-medium text-muted-foreground capitalize">
                          {field.field.replaceAll('_', ' ')}
                        </h3>
                        <p className="mt-1 text-base font-semibold break-words">
                          {field.value ?? 'Gap'}
                        </p>
                      </div>
                      <Badge variant="outline" className="capitalize">
                        {field.review?.carriedFrom
                          ? 'Carried over'
                          : (field.review?.decision ?? 'Pending')}
                      </Badge>
                    </div>
                    <blockquote className="rounded-md border-l-2 border-primary/30 bg-muted/70 px-3 py-2 text-sm break-words whitespace-pre-wrap text-muted-foreground">
                      {field.evidence ?? field.gapReason}
                    </blockquote>
                    {field.review?.decision === 'corrected' && (
                      <p className="text-sm">Corrected to {field.review.reviewedValue}</p>
                    )}
                    {field.review?.decision === 'approved' &&
                      field.review.reviewedValue !== field.value && (
                        <p className="text-sm">Approved value: {field.review.reviewedValue}</p>
                      )}
                    {field.review?.note && (
                      <p className="text-sm text-muted-foreground">{field.review.note}</p>
                    )}
                    {field.previous && (
                      <p className="border-t pt-2 text-sm text-muted-foreground">
                        Previous (v{field.previous.versionNumber}): {field.previous.value ?? 'Gap'}{' '}
                        · {field.previous.review?.decision ?? 'Pending'}{' '}
                        {field.previous.review?.reviewedValue} {field.previous.review?.note}
                      </p>
                    )}
                    {readOnly ? null : editing === field.id ? (
                      <form
                        className="space-y-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const data = new FormData(event.currentTarget);
                          void mutate(reviewUrl, {
                            decision: 'correct',
                            value: data.get('value'),
                            note: data.get('note'),
                          });
                        }}
                      >
                        <label className="grid gap-1 text-sm font-medium">
                          Corrected value
                          <input
                            name="value"
                            className={inputClass}
                            defaultValue={field.review?.reviewedValue ?? field.value ?? ''}
                            required
                            maxLength={2000}
                          />
                        </label>
                        <label className="grid gap-1 text-sm font-medium">
                          Note (optional)
                          <input
                            name="note"
                            className={inputClass}
                            defaultValue={field.review?.note ?? ''}
                            maxLength={2000}
                          />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <Button disabled={saving}>Save correction</Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={saving}
                            onClick={() => setEditing(undefined)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {field.value !== null && field.review?.decision !== 'approved' && (
                          <Button
                            type="button"
                            disabled={saving}
                            onClick={() => void mutate(reviewUrl, { decision: 'approve' })}
                          >
                            Approve
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          disabled={saving}
                          onClick={() => setEditing(field.id)}
                        >
                          Correct
                        </Button>
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
            <section
              className="min-w-0 overflow-hidden rounded-xl border bg-white shadow-sm lg:sticky lg:top-4"
              aria-label="Source PDF"
            >
              <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
                <h2 className="text-sm font-semibold">Source PDF</h2>
                <a href={pdf} className="text-sm font-medium text-primary hover:underline">
                  Open PDF
                </a>
              </div>
              <iframe
                title={`Source PDF version ${version.number}`}
                className="block h-[65vh] w-full lg:h-[calc(100dvh-7rem)]"
                src={pdf}
              />
            </section>
          </div>
        </>
      )}
    </main>
  );
}
