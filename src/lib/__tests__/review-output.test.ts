import { describe, it, expect } from 'vitest';
import {
  capReviewComments,
  buildFallbackSummary,
  buildReviewResult,
  MAX_REVIEW_COMMENTS,
  type ReviewCommentResult,
} from '../reviewer';

function makeComment(
  severity: ReviewCommentResult['severity'],
  filePath = 'src/index.ts',
  body = 'Fix this'
): ReviewCommentResult {
  return { filePath, line: 1, side: 'RIGHT', body, severity };
}

describe('capReviewComments', () => {
  it('returns comments unchanged when under the cap', () => {
    const comments = [makeComment('info', 'a.ts'), makeComment('critical', 'b.ts')];
    const { kept, dropped } = capReviewComments(comments, 10);
    expect(kept).toHaveLength(2);
    expect(dropped).toBe(0);
    // Original order preserved — no re-sorting when nothing is dropped
    expect(kept[0].filePath).toBe('a.ts');
    expect(kept[1].filePath).toBe('b.ts');
  });

  it('keeps the most severe comments when over the cap', () => {
    const comments = [
      makeComment('info', 'info-1.ts'),
      makeComment('warning', 'warn-1.ts'),
      makeComment('info', 'info-2.ts'),
      makeComment('critical', 'crit-1.ts'),
      makeComment('info', 'info-3.ts'),
      makeComment('error', 'err-1.ts'),
    ];
    const { kept, dropped } = capReviewComments(comments, 3);
    expect(dropped).toBe(3);
    expect(kept.map((c) => c.filePath)).toEqual(['crit-1.ts', 'err-1.ts', 'warn-1.ts']);
  });

  it('is stable among comments of equal severity', () => {
    const comments = [
      makeComment('info', 'first.ts'),
      makeComment('warning', 'w.ts'),
      makeComment('info', 'second.ts'),
      makeComment('info', 'third.ts'),
    ];
    const { kept } = capReviewComments(comments, 2);
    // warning first, then the first info in original order
    expect(kept.map((c) => c.filePath)).toEqual(['w.ts', 'first.ts']);
  });

  it('treats max <= 0 as unlimited', () => {
    const comments = Array.from({ length: 20 }, (_, i) => makeComment('info', `f${i}.ts`));
    const { kept, dropped } = capReviewComments(comments, 0);
    expect(kept).toHaveLength(20);
    expect(dropped).toBe(0);
  });

  it('exposes the default cap constant', () => {
    expect(MAX_REVIEW_COMMENTS).toBeGreaterThan(0);
  });
});

describe('buildFallbackSummary', () => {
  it('produces a clean summary for empty reviews with approve verdict', () => {
    const summary = buildFallbackSummary('approve', []);
    expect(summary).toContain('no issues found');
  });

  it('explains the situation when no findings and no verdict', () => {
    const summary = buildFallbackSummary(undefined, []);
    expect(summary).toContain('did not return specific findings');
  });

  it('counts findings by severity and states the verdict', () => {
    const comments = [
      makeComment('critical'),
      makeComment('error'),
      makeComment('error'),
      makeComment('info'),
    ];
    const summary = buildFallbackSummary('request_changes', comments);
    expect(summary).toContain('4 finding(s)');
    expect(summary).toContain('1 critical, 2 error, 1 info');
    expect(summary).toContain('Verdict: changes requested.');
  });
});

describe('buildReviewResult — cap and summary fallback integration', () => {
  it('falls back to a deterministic summary when the model omits one', () => {
    const parsed = {
      action: 'final_review',
      overallScore: 'request_changes',
      comments: [{ filePath: 'a.ts', line: 3, side: 'RIGHT', body: 'SQL injection risk', severity: 'critical' }],
    };
    const steps: never[] = [];
    const result = buildReviewResult(parsed, steps, 'test-model', 100);
    expect(result.summary).toContain('1 finding(s): 1 critical');
    expect(result.summary).toContain('Verdict: changes requested.');
    expect(result.comments).toHaveLength(1);
  });

  it('caps comments, appends an omission note and records a comment_cap step', () => {
    const comments = Array.from({ length: 14 }, (_, i) => ({
      filePath: `f${i}.ts`,
      line: i + 1,
      side: 'RIGHT',
      body: `issue ${i}`,
      severity: i < 2 ? 'critical' : 'info',
    }));
    const parsed = {
      action: 'final_review',
      summary: 'Original model summary',
      overallScore: 'comment',
      comments,
    };
    const steps: Array<Record<string, unknown>> = [];
    const result = buildReviewResult(parsed, steps as never, 'test-model', 100, undefined, undefined, 10);

    expect(result.comments).toHaveLength(10);
    // The two critical findings survive the cap
    expect(result.comments.filter((c) => c.severity === 'critical')).toHaveLength(2);
    expect(result.summary).toContain('Original model summary');
    expect(result.summary).toContain('4 additional lower-severity finding(s) omitted');
    expect(steps.some((s) => s.step === 'comment_cap')).toBe(true);
  });

  it('leaves reviews untouched when comments fit the cap', () => {
    const parsed = {
      action: 'final_review',
      summary: 'Fine',
      overallScore: 'approve',
      comments: [makeComment('info')],
    };
    const steps: never[] = [];
    const result = buildReviewResult(parsed, steps, 'test-model', 100, undefined, undefined, 10);
    expect(result.summary).toBe('Fine');
    expect(result.comments).toHaveLength(1);
    expect(steps.some((s) => (s as Record<string, unknown>).step === 'comment_cap')).toBe(false);
  });
});
