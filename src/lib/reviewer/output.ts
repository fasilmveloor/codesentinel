import type { AgentStep, ReviewCommentResult, ReviewResult, TokenUsage } from './types';

// --- Parse review from content ---

export function parseReviewFromContent(content: string): Record<string, unknown> | null {
  const jsonMatch = content.match(/```json\s*([\s\S]*?)```/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1].trim());
      if (parsed.action === 'final_review' || parsed.overallScore) return parsed;
    } catch { /* */ }
  }
  try {
    const parsed = JSON.parse(content.trim());
    if (parsed.action === 'final_review' || parsed.overallScore) return parsed;
  } catch { /* */ }
  return null;
}

// --- Build ReviewResult ---

/** Default cap on AI-generated review comments per review (0 = unlimited) */
export const MAX_REVIEW_COMMENTS = 10;

const SEVERITY_PRIORITY: Record<string, number> = {
  critical: 0,
  error: 1,
  warning: 2,
  info: 3,
};

/**
 * Cap the number of comments in a review, keeping the most severe ones.
 * Order of the kept comments follows severity (critical first) so the most
 * important findings surface at the top of the review.
 */
export function capReviewComments(
  comments: ReviewCommentResult[],
  max: number
): { kept: ReviewCommentResult[]; dropped: number } {
  if (!Number.isFinite(max) || max <= 0 || comments.length <= max) {
    return { kept: comments, dropped: 0 };
  }
  const sorted = [...comments].sort(
    (a, b) => (SEVERITY_PRIORITY[a.severity] ?? 3) - (SEVERITY_PRIORITY[b.severity] ?? 3)
  );
  return { kept: sorted.slice(0, max), dropped: comments.length - max };
}

/**
 * Deterministic summary for reviews where the model failed to produce one.
 * Counts findings by severity so the PR body is never empty or useless.
 */
export function buildFallbackSummary(
  overallScore: string | undefined,
  comments: ReviewCommentResult[]
): string {
  if (comments.length === 0) {
    if (overallScore === 'approve') {
      return 'Review completed — no issues found. The code looks good to merge from an AI review perspective.';
    }
    return 'Review completed. The AI did not return specific findings for this diff; see the diff itself or re-run the review with /review for a deeper pass.';
  }

  const counts = new Map<string, number>();
  for (const c of comments) {
    counts.set(c.severity, (counts.get(c.severity) || 0) + 1);
  }
  const parts: string[] = [];
  const order = ['critical', 'error', 'warning', 'info'];
  for (const sev of order) {
    const n = counts.get(sev);
    if (n) parts.push(`${n} ${sev}`);
  }

  const verdict =
    overallScore === 'approve'
      ? 'Verdict: approve.'
      : overallScore === 'request_changes'
        ? 'Verdict: changes requested.'
        : 'Verdict: comment.';

  return `Review completed with ${comments.length} finding(s): ${parts.join(', ')}. ${verdict} See the inline comments for details.`;
}

export function buildReviewResult(
  parsed: Record<string, unknown>,
  agentSteps: AgentStep[],
  modelUsed: string,
  totalTokens: number,
  tokenUsage?: TokenUsage,
  hallucinationWarnings?: string[],
  maxComments?: number
): ReviewResult {
  const allComments: ReviewCommentResult[] = ((parsed.comments || []) as Array<Record<string, unknown>>).map((c) => ({
    filePath: (c.filePath as string) || '',
    line: (c.line as number) || null,
    side: (c.side as 'LEFT' | 'RIGHT') || null,
    body: (c.body as string) || '',
    severity: (c.severity as 'info' | 'warning' | 'error' | 'critical') || 'info',
  }));

  const cap = Number.isFinite(maxComments) && (maxComments as number) > 0 ? (maxComments as number) : 0;
  const { kept, dropped } = capReviewComments(allComments, cap);

  let summary = ((parsed.summary as string) || '').trim();
  if (!summary) {
    summary = buildFallbackSummary(parsed.overallScore as string, kept);
  }
  if (dropped > 0) {
    summary += `\n\n(${dropped} additional lower-severity finding(s) omitted to stay within the ${cap}-comment limit.)`;
  }

  agentSteps.push({
    step: 'review',
    description: `Produced final review: ${parsed.overallScore || 'comment'} with ${kept.length} comment(s)${dropped > 0 ? ` (${dropped} omitted by cap)` : ''}`,
    timestamp: new Date().toISOString(),
    reasoning: 'All investigation steps complete, producing structured review output',
    conclusion: `Final verdict: ${parsed.overallScore || 'comment'}. Found ${kept.length} issue(s). Summary: ${summary.substring(0, 200)}`,
  });

  if (dropped > 0) {
    agentSteps.push({
      step: 'comment_cap',
      description: `Capped review comments at ${cap} (${dropped} lower-severity findings omitted)`,
      timestamp: new Date().toISOString(),
      reasoning: 'Large PRs can produce an unhelpful wall of comments; keeping the most severe findings makes the review actionable',
      conclusion: `Kept ${kept.length} most severe finding(s); ${dropped} omitted. Configure via the max_review_comments setting (0 disables the cap).`,
    });
  }

  return {
    summary,
    overallScore: (parsed.overallScore as 'approve' | 'request_changes' | 'comment') || 'comment',
    comments: kept,
    agentSteps,
    modelUsed,
    tokensUsed: totalTokens,
    tokenUsage,
    hallucinationWarnings,
  };
}
