import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { logger } from '@/lib/logger';
import {
  bucketReviewsByDay,
  normalizeSeverityCounts,
  normalizeScoreCounts,
  normalizePlatformCounts,
} from '@/lib/stats';
import { getTokenBudgetStatus } from '@/lib/budget';
import { ACTIVITY_WINDOW_DAYS } from '@/lib/constants';

/**
 * GET /api/stats — aggregate metrics for the dashboard charts.
 *
 * Returns severity distribution of review comments, review activity for the
 * last 14 days, platform split, score split and token usage aggregates.
 * All data stays on-instance; requires an authenticated session.
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  try {
    const windowStart = new Date(Date.now() - (ACTIVITY_WINDOW_DAYS - 1) * 24 * 60 * 60 * 1000);
    windowStart.setUTCHours(0, 0, 0, 0);

    const [severityRows, scoreRows, platformRows, recentReviews, tokenAgg, budget] = await Promise.all([
      db.reviewComment.groupBy({ by: ['severity'], _count: { _all: true } }),
      db.review.groupBy({ by: ['overallScore'], _count: { _all: true } }),
      db.review.groupBy({ by: ['platform'], _count: { _all: true } }),
      db.review.findMany({
        where: { createdAt: { gte: windowStart } },
        select: { createdAt: true, status: true },
      }),
      db.review.aggregate({
        _sum: { tokensUsed: true },
        _avg: { tokensUsed: true },
      }),
      getTokenBudgetStatus(),
    ]);

    return NextResponse.json({
      severity: normalizeSeverityCounts(severityRows),
      activity: bucketReviewsByDay(recentReviews, ACTIVITY_WINDOW_DAYS),
      platforms: normalizePlatformCounts(platformRows),
      scores: normalizeScoreCounts(scoreRows),
      tokens: {
        total: tokenAgg._sum.tokensUsed || 0,
        average: Math.round(tokenAgg._avg.tokensUsed || 0),
      },
      budget,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    logger.error('Failed to compute stats', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
