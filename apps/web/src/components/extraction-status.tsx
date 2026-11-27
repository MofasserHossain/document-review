import { Badge } from '@/components/ui/badge';

const labels: Record<string, string> = {
  queued: 'Queued',
  extracting: 'Extracting',
  extracted: 'Extracted',
  failed: 'Failed',
};
const colors: Record<string, string> = {
  queued: 'border-slate-200 bg-slate-50 text-slate-700',
  extracting: 'border-blue-200 bg-blue-50 text-blue-800',
  extracted: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  failed: 'border-red-200 bg-red-50 text-red-800',
};

export function ExtractionStatus({ status }: { status: string }) {
  return (
    <Badge variant="outline" className={colors[status]}>
      {labels[status] ?? status}
    </Badge>
  );
}
