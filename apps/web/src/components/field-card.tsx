'use client';

import { useState } from 'react';

import { CorrectionForm } from '@/components/correction-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { Field } from '@/queries/documents';
import { useReviewField } from '@/queries/reviews';

// One extracted value beside its source quote. The card sends its own review, disables only its own
// buttons while saving, and shows a failed save beside the value.
export function FieldCard({ field, readOnly }: { field: Field; readOnly: boolean }) {
  const [editing, setEditing] = useState(false);
  const review = useReviewField(field.id);
  const saving = review.isPending;
  return (
    <article className="space-y-3 rounded-lg border bg-white p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-medium text-muted-foreground capitalize">
            {field.field.replaceAll('_', ' ')}
          </h3>
          <p className="mt-1 text-base font-semibold break-words">{field.value ?? 'Gap'}</p>
        </div>
        <Badge variant="outline" className="capitalize">
          {field.review?.carriedFrom ? 'Carried over' : (field.review?.decision ?? 'Pending')}
        </Badge>
      </div>
      <blockquote className="rounded-md border-l-2 border-primary/30 bg-muted/70 px-3 py-2 text-sm break-words whitespace-pre-wrap text-muted-foreground">
        {field.evidence ?? field.gapReason}
      </blockquote>
      {field.review?.decision === 'corrected' && (
        <p className="text-sm">Corrected to {field.review.reviewedValue}</p>
      )}
      {field.review?.decision === 'approved' && field.review.reviewedValue !== field.value && (
        <p className="text-sm">Approved value: {field.review.reviewedValue}</p>
      )}
      {field.review?.note && <p className="text-sm text-muted-foreground">{field.review.note}</p>}
      {field.previous && (
        <p className="border-t pt-2 text-sm text-muted-foreground">
          Previous (v{field.previous.versionNumber}): {field.previous.value ?? 'Gap'} ·{' '}
          {field.previous.review?.decision ?? 'Pending'} {field.previous.review?.reviewedValue}{' '}
          {field.previous.review?.note}
        </p>
      )}
      {review.error && (
        <p role="alert" className="text-sm text-red-700">
          {review.error.message}
        </p>
      )}
      {readOnly ? null : editing ? (
        <CorrectionForm
          type={field.type}
          value={String(field.review?.reviewedValue ?? field.value ?? '')}
          note={field.review?.note ?? ''}
          saving={saving}
          onSave={(correction) =>
            review.mutate(
              { decision: 'correct', ...correction },
              { onSuccess: () => setEditing(false) },
            )
          }
          onCancel={() => setEditing(false)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {field.value !== null && field.review?.decision !== 'approved' && (
            <Button
              type="button"
              disabled={saving}
              onClick={() => review.mutate({ decision: 'approve' })}
            >
              {saving ? 'Approving…' : 'Approve'}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => {
              review.reset();
              setEditing(true);
            }}
          >
            Correct
          </Button>
        </div>
      )}
    </article>
  );
}
