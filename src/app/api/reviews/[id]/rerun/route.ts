import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { fetchPRInfo, upsertRepository } from '@/lib/github';
import { fetchMRChanges, upsertGitLabRepository } from '@/lib/gitlab';
import { startReview } from '@/lib/review-runner';
import { requireAuth } from '@/lib/auth';
import { logger } from '@/lib/logger';

/**
 * POST /api/reviews/:id/rerun — re-run the AI review for an existing review.
 *
 * Fetches fresh PR/MR data from the platform and starts a new review linked
 * to the same repository. The previous review record is left untouched so the
 * history stays intact.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  try {
    const { id } = await params;
    const existing = await db.review.findUnique({
      where: { id },
      include: { repository: true },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Review not found' }, { status: 404 });
    }

    if (existing.status === 'pending' || existing.status === 'reviewing') {
      return NextResponse.json(
        { error: 'This review is still in progress. Wait for it to finish before re-running.' },
        { status: 409 }
      );
    }

    const repository = existing.repository;
    const prNumber = existing.prNumber;
    const owner = repository.owner;
    const repo = repository.name;

    if (existing.platform === 'gitlab') {
      const repositoryId = await upsertGitLabRepository(owner, repo);
      let mrInfo;
      let shaContext;
      try {
        const result = await fetchMRChanges(owner, repo, prNumber);
        mrInfo = result.mrInfo;
        shaContext = { baseSha: mrInfo.baseSha, headSha: mrInfo.headSha, startSha: mrInfo.startSha };
      } catch (error) {
        return NextResponse.json(
          { error: `Failed to fetch MR info: ${error instanceof Error ? error.message : 'Unknown error'}` },
          { status: 400 }
        );
      }

      const { reviewId } = await startReview({
        platform: 'gitlab',
        owner,
        repo,
        prNumber,
        repositoryId,
        prInfo: {
          title: mrInfo.title,
          author: mrInfo.author,
          body: mrInfo.description,
          baseBranch: mrInfo.targetBranch,
          headBranch: mrInfo.sourceBranch,
          additions: mrInfo.additions,
          deletions: mrInfo.deletions,
          changedFiles: mrInfo.changedFiles,
          url: mrInfo.url,
        },
        isReReview: true,
        shaContext,
      });

      return NextResponse.json({ message: 'Re-review started', reviewId });
    }

    const repositoryId = await upsertRepository(owner, repo, repository.installationId ?? undefined, 'github');

    let prInfo;
    try {
      prInfo = await fetchPRInfo(owner, repo, prNumber, repository.installationId ?? undefined);
    } catch (error) {
      return NextResponse.json(
        { error: `Failed to fetch PR info: ${error instanceof Error ? error.message : 'Unknown error'}` },
        { status: 400 }
      );
    }

    const { reviewId } = await startReview({
      platform: 'github',
      owner,
      repo,
      prNumber,
      repositoryId,
      prInfo,
      isReReview: true,
    });

    return NextResponse.json({ message: 'Re-review started', reviewId });
  } catch (error) {
    logger.error('Rerun review error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
