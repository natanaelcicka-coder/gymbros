import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';

// Nunca solo color: ícono + texto (AGENTS.md §3).
const MAP = {
  green: { Icon: CheckCircle2, label: 'Al día', className: 'text-success' },
  yellow: { Icon: AlertTriangle, label: 'Vence pronto', className: 'text-warning' },
  red: { Icon: XCircle, label: 'Vencida / sin plan', className: 'text-destructive' },
} as const;

export function AccessBadge({ status }: { status: string }) {
  const item = MAP[status as keyof typeof MAP] ?? MAP.red;
  const { Icon, label, className } = item;
  return (
    <span className={`inline-flex items-center gap-1 text-sm ${className}`}>
      <Icon aria-hidden className="size-4" />
      {label}
    </span>
  );
}
