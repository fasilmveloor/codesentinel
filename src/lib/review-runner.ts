import { db } from '@/lib/db';
import { postPRReview } from '@/lib/github';
import { postMRDiscussion, postMRNote } from '@/lib/gitlab';
import { reviewPR } from '@/lib/reviewer';
import { withTimeout } from '@/lib/review-timeout';
import { REVIEW_TIMEOUT_MS } from '@/lib/constants';
import { logger } from '@/lib/logger';

/**
 * Shared review pipeline used by both the manual trigger endpoint and the
 * re-run endpoint. Creates the Review row synchronously (so the UI can
 * navigate to it immediately) and runs the AI review in the background.
 */

export interface PrInfoInput {
  title: string;
  author: string;
  body: string;
  baseBranch: string;
  headBranch: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  url?: string;
  headSha?: string;
}

interface StartReviewOptions {
  platform: 'github' | 'gitlab';
  owner: string;
  repo: string;
  prNumber: number;
  repositoryId: string;
  prInfo: PrInfoInput;
  isReReview?: boolean;
  // GitLab only: sha context required to position inline discussions
  shaContext?: { baseSha?: string; headSha?: string; startSha?: string };
}

export async function startReview(options: StartReviewOptions): Promise<{ reviewId: string }> {
  const { platform, owner, repo, prNumber, repositoryId, prInfo, isReReview = false, shaContext } = options;

  const review = await db.review.create({
    data: {
      repositoryId,
      platform,
      prNumber,
      prTitle: prInfo.title,
      prAuthor: prInfo.author,
      prUrl: prInfo.url || '',
      status: 'reviewing',
      headSha: prInfo.headSha || null,
      isReReview,
    },
  });

  // Fire-and-forget: the API responds immediately with the review id and the
  // dashboard polls /api/reviews for status updates.
  void (async () => {
    try {
      let diff: string;
      if (platform === 'github') {
        const { fetchPRDiff } = await import('@/lib/github');
        diff = await fetchPRDiff(owner, repo, prNumber);
      } else {
        const { fetchMRDiff } = await import('@/lib/gitlab');
        diff = await fetchMRDiff(owner, repo, prNumber);
      }

      const result = await withTimeout(
        reviewPR(diff, prInfo, { platform, owner, repo, prNumber, diff, repositoryId }),
        REVIEW_TIMEOUT_MS,
        review.id
      );

      await db.review.update({
        where: { id: review.id },
        data: {
          status: 'completed',
          summary: result.summary,
          overallScore: result.overallScore,
          agentSteps: JSON.stringify(result.agentSteps),
          modelUsed: result.modelUsed,
          tokensUsed: result.tokensUsed,
        },
      });

      if (result.comments.length > 0) {
        await db.reviewComment.createMany({
          data: result.comments.map((c) => ({
            reviewId: review.id,
            filePath: c.filePath,
            line: c.line,
            side: c.side,
            body: c.body,
            severity: c.severity,
          })),
        });
      }

      await postToPlatform(platform, owner, repo, prNumber, result, shaContext);
    } catch (error) {
      logger.error('Review processing failed', { error });
      await db.review
        .update({
          where: { id: review.id },
          data: {
            status: 'failed',
            summary: error instanceof Error ? error.message : 'Review processing failed',
          },
        })
        .catch(() => undefined);
    }
  })();

  return { reviewId: review.id };
}

async function postToPlatform(
  platform: 'github' | 'gitlab',
  owner: string,
  repo: string,
  prNumber: number,
  result: Awaited<ReturnType<typeof reviewPR>>,
  shaContext?: { baseSha?: string; headSha?: string; startSha?: string }
): Promise<void> {
  try {
    if (platform === 'github') {
      const eventMap: Record<string, 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT'> = {
        approve: 'APPROVE',
        request_changes: 'REQUEST_CHANGES',
        comment: 'COMMENT',
      };
      const ghEvent = eventMap[result.overallScore] || 'COMMENT';
      const ghComments = result.comments
        .filter((c) => c.line != null)
        .map((c) => ({
          path: c.filePath,
          line: c.line as number,
          side: c.side || 'RIGHT',
          body: `[**${c.severity?.toUpperCase() || 'INFO'}**] ${c.body}`,
        }));
      await postPRReview(owner, repo, prNumber, result.summary, ghEvent, ghComments);
    } else {
      const scoreEmoji: Record<string, string> = { approve: '✅', request_changes: '⚠️', comment: '💬' };
      await postMRNote(owner, repo, prNumber, `## AI Review ${scoreEmoji[result.overallScore] || '💬'}\n\n${result.summary}\n\n---\n*Powered by CodeSentinel*`);
      for (const comment of result.comments) {
        if (comment.line != null && shaContext?.baseSha && shaContext?.headSha && shaContext?.startSha) {
          try {
            await postMRDiscussion(owner, repo, prNumber, `[**${comment.severity?.toUpperCase() || 'INFO'}**] ${comment.body}`, {
              base_sha: shaContext.baseSha,
              head_sha: shaContext.headSha,
              start_sha: shaContext.startSha,
              position_type: 'text',
              new_path: comment.filePath,
              new_line: comment.line,
            });
          } catch {
            await postMRNote(owner, repo, prNumber, `**${comment.filePath}:${comment.line}** [${comment.severity?.toUpperCase() || 'INFO'}] ${comment.body}`);
          }
        } else {
          await postMRNote(owner, repo, prNumber, `**${comment.filePath}${comment.line ? `:${comment.line}` : ''}** [${comment.severity?.toUpperCase() || 'INFO'}] ${comment.body}`);
        }
      }
    }
  } catch (postError) {
    logger.error(`Failed to post review to ${platform === 'gitlab' ? 'GitLab' : 'GitHub'}`, { error: postError });
  }
}
