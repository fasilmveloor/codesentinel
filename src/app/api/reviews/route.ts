import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { DEFAULT_PAGE, DEFAULT_LIMIT, MAX_LIMIT } from '@/lib/constants';
import { logger } from '@/lib/logger';

const VALID_STATUSES = ['pending', 'reviewing', 'completed', 'failed', 'active'];
const VALID_SCORES = ['approve', 'request_changes', 'comment'];
const MAX_SEARCH_LENGTH = 100;

export async function GET(request: NextRequest) {
  // Auth check
  const authError = await requireAuth(request);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const rawPage = parseInt(searchParams.get('page') || '1', 10);
    const rawLimit = parseInt(searchParams.get('limit') || String(DEFAULT_LIMIT), 10);
    const status = searchParams.get('status') || undefined;
    const platform = searchParams.get('platform') || undefined;
    const score = searchParams.get('score') || undefined;
    const rawQuery = searchParams.get('q') || '';
    const query = rawQuery.trim().slice(0, MAX_SEARCH_LENGTH);

    // Validate page and limit
    const page = isNaN(rawPage) || rawPage < 1 ? DEFAULT_PAGE : rawPage;
    const limit = isNaN(rawLimit) || rawLimit < 1 ? DEFAULT_LIMIT : Math.min(rawLimit, MAX_LIMIT);

    // Build filters
    const where: Prisma.ReviewWhereInput = {};
    if (status === 'active') {
      // "Active" groups pending + reviewing for the clickable stat card
      where.status = { in: ['pending', 'reviewing'] };
    } else if (status && VALID_STATUSES.includes(status)) {
      where.status = status;
    }
    if (platform && ['github', 'gitlab'].includes(platform)) where.platform = platform;
    if (score && VALID_SCORES.includes(score)) where.overallScore = score;

    if (query) {
      where.OR = [
        { prTitle: { contains: query, mode: 'insensitive' } },
        { prAuthor: { contains: query, mode: 'insensitive' } },
        { repository: { is: { fullName: { contains: query, mode: 'insensitive' } } } },
      ];
    }

    const [reviews, total, statsTotal, statsApproved, statsChangesRequested, statsActive] = await Promise.all([
      db.review.findMany({
        where,
        include: {
          repository: {
            select: { fullName: true },
          },
          _count: {
            select: { comments: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.review.count({ where }),  // filtered total (for pagination)
      // Global stats across ALL reviews (not filtered by current filters)
      db.review.count(),  // unfiltered total
      db.review.count({ where: { overallScore: 'approve' } }),
      db.review.count({ where: { overallScore: 'request_changes' } }),
      db.review.count({ where: { status: { in: ['pending', 'reviewing'] } } }),
    ]);

    return NextResponse.json({
      reviews,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
      stats: {
        totalReviews: statsTotal,
        approved: statsApproved,
        changesRequested: statsChangesRequested,
        active: statsActive,
      },
    });
  } catch (error) {
    logger.error('Failed to fetch reviews', { error });
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
