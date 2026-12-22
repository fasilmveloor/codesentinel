'use client';

import {
  CheckCircle,
  AlertTriangle,
  XCircle,
  Info,
  Clock,
  Loader2,
  AlertCircle,
} from 'lucide-react';

const BADGE_BASE =
  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap';

// Status badge component
export function StatusBadge({ status }: { status: string }) {
  const variants: Record<string, { className: string; icon: React.ReactNode; label: string }> = {
    pending: {
      className: 'border-border bg-muted/60 text-muted-foreground',
      icon: <Clock className="h-3 w-3" />,
      label: 'Pending',
    },
    reviewing: {
      className: 'border-sky-500/30 bg-sky-500/10 text-sky-400',
      icon: <Loader2 className="h-3 w-3 animate-spin" />,
      label: 'Reviewing',
    },
    completed: {
      className: 'border-primary/30 bg-primary/10 text-primary',
      icon: <CheckCircle className="h-3 w-3" />,
      label: 'Completed',
    },
    failed: {
      className: 'border-red-500/30 bg-red-500/10 text-red-400',
      icon: <XCircle className="h-3 w-3" />,
      label: 'Failed',
    },
  };

  const config = variants[status] || variants.pending;

  return (
    <span className={`${BADGE_BASE} ${config.className}`}>
      {config.icon}
      {config.label}
    </span>
  );
}

// Score badge component
export function ScoreBadge({ score }: { score: string | null }) {
  if (!score) return <span className={BADGE_BASE + ' border-border bg-muted/40 text-muted-foreground'}>&mdash;</span>;

  const variants: Record<string, { className: string; icon: React.ReactNode; label: string }> = {
    approve: {
      className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
      icon: <CheckCircle className="h-3 w-3" />,
      label: 'Approved',
    },
    request_changes: {
      className: 'border-red-500/30 bg-red-500/10 text-red-400',
      icon: <AlertTriangle className="h-3 w-3" />,
      label: 'Changes Requested',
    },
    comment: {
      className: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
      icon: <Info className="h-3 w-3" />,
      label: 'Comment',
    },
  };

  const config = variants[score] || variants.comment;

  return (
    <span className={`${BADGE_BASE} ${config.className}`}>
      {config.icon}
      {config.label}
    </span>
  );
}

// Severity badge component
export function SeverityBadge({ severity }: { severity: string | null }) {
  if (!severity) return null;

  const variants: Record<string, { className: string; icon: React.ReactNode }> = {
    critical: {
      className: 'border-red-500/40 bg-red-500/15 text-red-400',
      icon: <AlertCircle className="h-3 w-3" />,
    },
    error: {
      className: 'border-orange-500/40 bg-orange-500/15 text-orange-400',
      icon: <XCircle className="h-3 w-3" />,
    },
    warning: {
      className: 'border-amber-500/40 bg-amber-500/15 text-amber-400',
      icon: <AlertTriangle className="h-3 w-3" />,
    },
    info: {
      className: 'border-sky-500/40 bg-sky-500/15 text-sky-400',
      icon: <Info className="h-3 w-3" />,
    },
  };

  const config = variants[severity] || variants.info;

  return (
    <span className={`${BADGE_BASE} ${config.className}`}>
      {config.icon}
      {severity.toUpperCase()}
    </span>
  );
}
