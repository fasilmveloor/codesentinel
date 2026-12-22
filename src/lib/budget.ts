import { db } from '@/lib/db';
import { logger } from '@/lib/logger';

/**
 * Token budget tracking.
 *
 * Administrators configure a monthly token budget (and optionally a cost per
 * million tokens) in Settings. The budget status is computed on demand and
 * surfaced through GET /api/stats so the dashboard can warn before the
 * budget is blown.
 */

export type BudgetLevel = 'disabled' | 'ok' | 'warning' | 'exceeded';

export interface TokenBudgetStatus {
  /** Whether a monthly budget is configured */
  enabled: boolean;
  /** Configured monthly budget in tokens (0 when disabled) */
  budgetTokens: number;
  /** Tokens consumed by reviews created in the current calendar month */
  usedTokens: number;
  /** usedTokens / budgetTokens * 100, rounded to one decimal; null when disabled */
  percent: number | null;
  /** disabled | ok (<80%) | warning (>=80%) | exceeded (>=100%) */
  level: BudgetLevel;
  /** Optional USD price per 1M tokens, from the `token_cost_per_1m` config */
  costPerMillion: number | null;
  /** Estimated spend for the current month, when costPerMillion is set */
  estimatedCostUsd: number | null;
  /** Start of the current measurement month (ISO string) */
  monthStart: string;
}

/** Fraction of the budget at which the warning level kicks in */
export const BUDGET_WARNING_THRESHOLD = 0.8;

export function startOfMonth(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}

/**
 * Pure budget computation — unit-testable without a database.
 */
export function computeBudgetStatus(
  budgetTokens: number,
  usedTokens: number,
  costPerMillion: number | null = null,
  now: Date = new Date()
): TokenBudgetStatus {
  const budget = Number.isFinite(budgetTokens) && budgetTokens > 0 ? Math.floor(budgetTokens) : 0;
  const used = Number.isFinite(usedTokens) && usedTokens > 0 ? Math.floor(usedTokens) : 0;

  let level: BudgetLevel = 'disabled';
  let percent: number | null = null;

  if (budget > 0) {
    percent = Math.round((used / budget) * 1000) / 10;
    if (used >= budget) level = 'exceeded';
    else if (used >= budget * BUDGET_WARNING_THRESHOLD) level = 'warning';
    else level = 'ok';
  }

  const hasCost = costPerMillion !== null && Number.isFinite(costPerMillion) && costPerMillion > 0;

  return {
    enabled: budget > 0,
    budgetTokens: budget,
    usedTokens: used,
    percent,
    level,
    costPerMillion: hasCost ? (costPerMillion as number) : null,
    estimatedCostUsd: hasCost ? Math.round(((used / 1_000_000) * (costPerMillion as number)) * 100) / 100 : null,
    monthStart: startOfMonth(now).toISOString(),
  };
}

function parseNumericConfig(value: string | undefined | null): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * Reads the budget configuration and aggregates token usage for the current
 * month. Never throws — a database hiccup degrades to a disabled status.
 */
export async function getTokenBudgetStatus(): Promise<TokenBudgetStatus> {
  try {
    const [budgetConfig, costConfig, usage] = await Promise.all([
      db.appConfig.findUnique({ where: { key: 'token_budget_monthly' } }),
      db.appConfig.findUnique({ where: { key: 'token_cost_per_1m' } }),
      db.review.aggregate({
        _sum: { tokensUsed: true },
        where: { createdAt: { gte: startOfMonth() } },
      }),
    ]);

    const budget = parseNumericConfig(budgetConfig?.value) ?? 0;
    const cost = parseNumericConfig(costConfig?.value);

    return computeBudgetStatus(budget, usage._sum.tokensUsed || 0, cost);
  } catch (error) {
    logger.error('Failed to compute token budget status', { error });
    return computeBudgetStatus(0, 0, null);
  }
}
