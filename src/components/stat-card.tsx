import { motion } from 'framer-motion';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export type StatTone = 'primary' | 'emerald' | 'amber' | 'red' | 'sky';

const TONES: Record<StatTone, { chip: string; text: string }> = {
  primary: { chip: 'bg-primary/15 text-primary', text: 'text-foreground' },
  emerald: { chip: 'bg-emerald-500/15 text-emerald-400', text: 'text-foreground' },
  amber: { chip: 'bg-amber-500/15 text-amber-400', text: 'text-foreground' },
  red: { chip: 'bg-red-500/15 text-red-400', text: 'text-foreground' },
  sky: { chip: 'bg-sky-500/15 text-sky-400', text: 'text-foreground' },
};

interface StatCardProps {
  title: string;
  value: number | string;
  icon: React.ReactNode;
  description?: string;
  tone?: StatTone;
  pulse?: boolean;
  index?: number;
  /** When provided, the card becomes a filter toggle button */
  onClick?: () => void;
  /** Visual state for clickable filter cards */
  active?: boolean;
  /** Accessible label for toggle behaviour, e.g. "Filter by approved" */
  filterLabel?: string;
}

export function StatCard({
  title,
  value,
  icon,
  description,
  tone = 'primary',
  pulse = false,
  index = 0,
  onClick,
  active = false,
  filterLabel,
}: StatCardProps) {
  const t = TONES[tone];

  const inner = (
    <Card
      className={cn(
        'card-highlight relative overflow-hidden border-border/80 bg-card p-5 transition-[box-shadow,border-color,transform] duration-200',
        onClick &&
          'cursor-pointer hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        onClick && active && 'border-primary/60 ring-1 ring-primary/50 shadow-[0_0_18px_-6px_var(--primary)]'
      )}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-pressed={onClick ? active : undefined}
      aria-label={onClick ? `${filterLabel || `Filter by ${title}`}, ${active ? 'currently applied' : 'not applied'}` : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-muted-foreground">{title}</p>
            <div className="mt-2 flex items-baseline gap-2">
              <span className={cn('text-3xl font-semibold tabular-nums tracking-tight', t.text)}>
                {value}
              </span>
              {description && (
                <span className="truncate text-xs text-muted-foreground">{description}</span>
              )}
            </div>
          </div>
          <div
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
              t.chip
            )}
          >
            {pulse ? <span className="relative flex h-4 w-4">{icon}</span> : icon}
          </div>
        </div>
        {/* Accent hairline */}
        <div
          className={cn(
            'absolute inset-x-0 bottom-0 h-px opacity-60',
            tone === 'primary' && 'bg-gradient-to-r from-transparent via-primary/50 to-transparent',
            tone === 'emerald' && 'bg-gradient-to-r from-transparent via-emerald-500/60 to-transparent',
            tone === 'amber' && 'bg-gradient-to-r from-transparent via-amber-500/60 to-transparent',
            tone === 'red' && 'bg-gradient-to-r from-transparent via-red-500/60 to-transparent',
            tone === 'sky' && 'bg-gradient-to-r from-transparent via-sky-500/60 to-transparent'
          )}
        />
      </Card>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: index * 0.06, ease: 'easeOut' }}
    >
      {inner}
    </motion.div>
  );
}
