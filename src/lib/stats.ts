import { logger } from '@/lib/logger';

/**
 * Aggregation helpers for the /api/stats endpoint.
 *
 * These are pure functions so they can be unit-tested without a database:
 * the route fetches raw rows/counts via Prisma and delegates the shaping here.
 */

export interface ActivityDay {
  date: string; // YYYY-MM-DD
  count: number;
  completed: number;
}

export interface SeverityCount {
  severity: string;
  count: number;
}

const SEVERITY_ORDER: Array<string | null> = ['critical', 'error', 'warning', 'info', null];
const SEVERITY_LABELS: Record<string, string> = {
  critical: 'critical',
  error: 'error',
  warning: 'warning',
  info: 'info',
  unknown: 'unknown',
};

/**
 * Bucket reviews into per-day counts for the last `days` days (including today).
 * Days with no reviews still produce a zero entry so charts have a continuous axis.
 */
export function bucketReviewsByDay(
  reviews: Array<{ createdAt: Date | string; status?: string }>,
  days: number,
  now: Date = new Date()
): ActivityDay[] {
  if (!Number.isFinite(days) || days < 1 || days > 90) {
    logger.warn('Invalid activity window, falling back to 14 days', { days });
    days = 14;
  }

  const buckets = new Map<string, ActivityDay>();
  const dayMs = 24 * 60 * 60 * 1000;

  // Pre-fill the window so empty days exist
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * dayMs);
    const key = d.toISOString().slice(0, 10);
    buckets.set(key, { date: key, count: 0, completed: 0 });
  }

  for (const review of reviews) {
    const created = review.createdAt instanceof Date ? review.createdAt : new Date(review.createdAt);
    if (isNaN(created.getTime())) continue;
    const key = created.toISOString().slice(0, 10);
    const bucket = buckets.get(key);
    if (!bucket) continue; // outside the window (defensive)
    bucket.count += 1;
    if (review.status === 'completed') bucket.completed += 1;
  }

  return Array.from(buckets.values());
}

/**
 * Normalize Prisma groupBy rows for comment severities into a fixed-order list.
 * Rows without a severity are grouped as "unknown".
 */
export function normalizeSeverityCounts(
  rows: Array<{ severity: string | null; _count: number | { _all: number } | Record<string, number> }>
): SeverityCount[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = row.severity === null || row.severity === undefined ? 'unknown' : String(row.severity);
    const raw = row._count;
    const n = typeof raw === 'number' ? raw : typeof raw?._all === 'number' ? raw._all : 0;
    counts.set(key, (counts.get(key) || 0) + n);
  }
  return SEVERITY_ORDER.map((s) => {
    const label = s === null ? 'unknown' : SEVERITY_LABELS[String(s)] || String(s);
    return { severity: label, count: counts.get(label) || 0 };
  }).filter((entry) => entry.count > 0 || entry.severity !== 'unknown');
}

/**
 * Normalize Prisma groupBy rows for review overallScore into approve/request_changes/comment buckets.
 */
export function normalizeScoreCounts(
  rows: Array<{ overallScore: string | null; _count: number | { _all: number } | Record<string, number> }>
): SeverityCount[] {
  const labels: Record<string, string> = {
    approve: 'approve',
    request_changes: 'request_changes',
    comment: 'comment',
  };
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = row.overallScore === null || row.overallScore === undefined ? 'none' : labels[String(row.overallScore)] || String(row.overallScore);
    const raw = row._count;
    const n = typeof raw === 'number' ? raw : typeof raw?._all === 'number' ? raw._all : 0;
    counts.set(key, (counts.get(key) || 0) + n);
  }
  const order = ['approve', 'request_changes', 'comment', 'none'];
  return order
    .map((key) => ({ severity: key, count: counts.get(key) || 0 }))
    .filter((entry) => entry.count > 0);
}

/**
 * Normalize Prisma groupBy rows for platforms (github/gitlab) into a sorted list.
 */
export function normalizePlatformCounts(
  rows: Array<{ platform: string | null; _count: number | { _all: number } | Record<string, number> }>
): SeverityCount[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = row.platform === null || row.platform === undefined ? 'unknown' : String(row.platform);
    const raw = row._count;
    const n = typeof raw === 'number' ? raw : typeof raw?._all === 'number' ? raw._all : 0;
    counts.set(key, (counts.get(key) || 0) + n);
  }
  return Array.from(counts.entries())
    .map(([platform, count]) => ({ severity: platform, count }))
    .sort((a, b) => b.count - a.count);
}
