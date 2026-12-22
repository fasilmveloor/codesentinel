'use client';

import { AlertTriangle, TrendingUp, Wallet } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { TokenBudgetStatus } from '@/lib/budget';

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

/**
 * Monthly token budget alert banner. Renders nothing while the budget is
 * disabled or still comfortably within limits; shows an amber warning at
 * >=80% and a red alert once the budget is exceeded.
 */
export function BudgetBanner({ budget }: { budget: TokenBudgetStatus | null }) {
  if (!budget || !budget.enabled || budget.level === 'ok') return null;

  const exceeded = budget.level === 'exceeded';
  const percent = budget.percent ?? 0;
  const barPercent = Math.min(percent, 100);

  return (
    <Card
      className={cn(
        'relative overflow-hidden border p-4',
        exceeded
          ? 'border-red-500/40 bg-red-500/5'
          : 'border-amber-500/40 bg-amber-500/5'
      )}
      role="alert"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-3">
          <span
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
              exceeded ? 'bg-red-500/15 text-red-400' : 'bg-amber-500/15 text-amber-400'
            )}
          >
            {exceeded ? <AlertTriangle className="h-4 w-4" /> : <Wallet className="h-4 w-4" />}
          </span>
          <div>
            <p className={cn('text-sm font-semibold', exceeded ? 'text-red-400' : 'text-amber-400')}>
              {exceeded
                ? 'Monthly token budget exceeded'
                : 'Approaching monthly token budget'}
            </p>
            <p className="text-xs text-muted-foreground">
              {formatTokens(budget.usedTokens)} of {formatTokens(budget.budgetTokens)} tokens used
              this month
              {budget.estimatedCostUsd !== null &&
                ` · ~$${budget.estimatedCostUsd.toFixed(2)} estimated spend`}
              . {exceeded
                ? 'New reviews will keep running — consider raising the budget in Settings.'
                : 'Review volume is trending above 80% of the configured budget.'}
            </p>
          </div>
        </div>

        <div className="ml-auto flex min-w-[180px] flex-1 items-center gap-3 sm:flex-none sm:basis-64">
          <div
            className={cn(
              'h-2 flex-1 overflow-hidden rounded-full bg-muted',
              exceeded ? 'text-red-500' : 'text-amber-500'
            )}
          >
            <div
              className={cn(
                'h-full rounded-full transition-all',
                exceeded ? 'bg-red-500' : 'bg-amber-500'
              )}
              style={{ width: `${barPercent}%` }}
              role="progressbar"
              aria-valuenow={percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Token budget usage"
            />
          </div>
          <span
            className={cn(
              'flex items-center gap-1 text-sm font-semibold tabular-nums',
              exceeded ? 'text-red-400' : 'text-amber-400'
            )}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            {percent}%
          </span>
        </div>
      </div>
    </Card>
  );
}
