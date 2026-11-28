'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useMemo } from 'react';
import { useForm } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import { correctionFormSchema } from '@/lib/schemas';
import type { FieldType } from '@review/core/evidence';

const inputClass = 'min-w-0 rounded-md border bg-white px-3 py-2 text-sm';

const hints: Record<FieldType, string> = {
  string: 'Text as it appears in the document.',
  date: 'A date, stored as YYYY-MM-DD.',
  money: 'An amount such as 1985.00. A currency symbol and commas are removed.',
  number: 'A number such as 24.',
  percent: 'Percentage points, such as 4.2 for 4.2%.',
};

export type Correction = { value: string | number; note: string | null };

// Checks a correction against the field's type with the schema the review API applies.
export function CorrectionForm({
  type,
  value,
  note,
  saving,
  onSave,
  onCancel,
}: {
  type: FieldType;
  value: string;
  note: string;
  saving: boolean;
  onSave: (correction: Correction) => void;
  onCancel: () => void;
}) {
  const hintId = useId();
  const valueErrorId = useId();
  const noteErrorId = useId();
  const schema = useMemo(() => correctionFormSchema(type), [type]);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { value, note } });
  const numeric = type === 'money' || type === 'number' || type === 'percent';

  return (
    <form
      noValidate
      className="space-y-2"
      onSubmit={(event) => void handleSubmit((correction) => onSave(correction))(event)}
    >
      <label className="grid gap-1 text-sm font-medium">
        Corrected value
        <input
          {...register('value')}
          type={type === 'date' ? 'date' : 'text'}
          inputMode={numeric ? 'decimal' : undefined}
          className={inputClass}
          aria-invalid={Boolean(errors.value)}
          aria-describedby={errors.value ? `${hintId} ${valueErrorId}` : hintId}
        />
      </label>
      <p id={hintId} className="text-xs text-muted-foreground">
        {hints[type]}
      </p>
      {errors.value && (
        <p id={valueErrorId} role="alert" className="text-sm text-red-700">
          {errors.value.message}
        </p>
      )}
      <label className="grid gap-1 text-sm font-medium">
        Note (optional)
        <input
          {...register('note')}
          className={inputClass}
          aria-invalid={Boolean(errors.note)}
          aria-describedby={errors.note ? noteErrorId : undefined}
        />
      </label>
      {errors.note && (
        <p id={noteErrorId} role="alert" className="text-sm text-red-700">
          {errors.note.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={saving}>{saving ? 'Saving…' : 'Save correction'}</Button>
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
