import { Badge } from '@/components/ui/badge';
import { reviewState } from '@review/core/reviews';

export function ReviewStatus({ progress }: { progress: { pending: number } }) {
  return (
    <Badge
      variant="outline"
      className={
        progress.pending
          ? 'border-amber-200 bg-amber-50 text-amber-900'
          : 'border-emerald-200 bg-emerald-50 text-emerald-800'
      }
    >
      {reviewState(progress)}
    </Badge>
  );
}
