import { cn } from '@/lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('block rounded-md bg-muted motion-safe:animate-pulse', className)}
    />
  );
}
