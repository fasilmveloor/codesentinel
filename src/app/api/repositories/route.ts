import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { logger } from '@/lib/logger';

/**
 * GET /api/repositories — list every repository CodeSentinel has reviewed,
 * with review counts and the most recent review for quick triage.
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  try {
    const repositories = await db.repository.findMany({
      include: {
        _count: { select: { reviews: true } },
        reviews: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true, status: true, overallScore: true },
        },
      },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    });

    const totalReviews = repositories.reduce((sum, r) => sum + r._count.reviews, 0);

    return NextResponse.json({
      repositories: repositories.map((r) => ({
        id: r.id,
        platform: r.platform,
        fullName: r.fullName,
        owner: r.owner,
        name: r.name,
        installationId: r.installationId,
        gitlabHost: r.gitlabHost,
        isActive: r.isActive,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        reviewCount: r._count.reviews,
        lastReview: r.reviews[0] || null,
      })),
      stats: {
        total: repositories.length,
        active: repositories.filter((r) => r.isActive).length,
        totalReviews,
      },
    });
  } catch (error) {
    logger.error('Failed to fetch repositories', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
