import { NextRequest, NextResponse } from 'next/server';
import { fetchPRInfo, upsertRepository } from '@/lib/github';
import { fetchMRChanges, upsertGitLabRepository } from '@/lib/gitlab';
import { startReview } from '@/lib/review-runner';
import { requireAuth } from '@/lib/auth';
import { logger } from '@/lib/logger';

export async function POST(request: NextRequest) {
  // Auth check
  const authError = await requireAuth(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const { owner, repo, prNumber, platform } = body;

    if (!owner || !repo || !prNumber) {
      return NextResponse.json({ error: 'Missing required fields: owner, repo, prNumber' }, { status: 400 });
    }

    const isGitLab = platform === 'gitlab';

    if (isGitLab) {
      return triggerGitLabReview(owner, repo, Number(prNumber));
    } else {
      return triggerGitHubReview(owner, repo, Number(prNumber));
    }
  } catch (error) {
    logger.error('Trigger review error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

async function triggerGitHubReview(owner: string, repo: string, prNumber: number) {
  const repositoryId = await upsertRepository(owner, repo, undefined, 'github');

  let prInfo;
  try {
    prInfo = await fetchPRInfo(owner, repo, prNumber);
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
  });

  return NextResponse.json({ message: 'Review started', reviewId });
}

async function triggerGitLabReview(owner: string, repo: string, mrIid: number) {
  const repositoryId = await upsertGitLabRepository(owner, repo);

  let mrInfo;
  let shaContext;
  try {
    const result = await fetchMRChanges(owner, repo, mrIid);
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
    prNumber: mrIid,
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
    shaContext,
  });

  return NextResponse.json({ message: 'Review started', reviewId });
}
