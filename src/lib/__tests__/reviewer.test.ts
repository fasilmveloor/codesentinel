import { describe, it, expect } from 'vitest';
import { parseReviewFromContent, buildReviewResult } from '../reviewer';
import type { AgentStep } from '../reviewer';

describe('parseReviewFromContent', () => {
  describe('valid JSON in ```json code block', () => {
    it('should parse valid review with action=final_review', () => {
      const content = 'Some text before\n```json\n{"action": "final_review", "summary": "LGTM", "overallScore": "approve", "comments": []}\n```';
      const result = parseReviewFromContent(content);

      expect(result).not.toBeNull();
      expect(result!.action).toBe('final_review');
      expect(result!.summary).toBe('LGTM');
      expect(result!.overallScore).toBe('approve');
      expect(result!.comments).toEqual([]);
    });

    it('should parse valid review with overallScore but no action', () => {
      const content = '```json\n{"summary": "Needs work", "overallScore": "request_changes", "comments": [{"filePath": "a.ts", "line": 1, "body": "fix", "severity": "error"}]}\n```';
      const result = parseReviewFromContent(content);

      expect(result).not.toBeNull();
      expect(result!.overallScore).toBe('request_changes');
      expect(result!.comments).toHaveLength(1);
    });

    it('should handle JSON with whitespace around the code block', () => {
      const content = '```json\n  \n{"action": "final_review", "overallScore": "comment"}\n  \n```';
      const result = parseReviewFromContent(content);

      expect(result).not.toBeNull();
      expect(result!.overallScore).toBe('comment');
    });

    it('should ignore JSON in code block that is not a review', () => {
      const content = '```json\n{"action": "tool_call", "tool": "fetch_file"}\n```';
      const result = parseReviewFromContent(content);

      // Should fall through to raw JSON parsing and also not match there
      expect(result).toBeNull();
    });

    it('should return null when code block has invalid JSON and raw content is also unparseable', () => {
      const content = '```json\n{not valid json}\n```\nSome text after';
      const result = parseReviewFromContent(content);

      // The code block JSON is invalid, and the full content is also not valid JSON
      expect(result).toBeNull();
    });
  });

  describe('raw JSON content', () => {
    it('should parse raw JSON with action=final_review', () => {
      const content = '{"action": "final_review", "summary": "OK", "overallScore": "approve", "comments": []}';
      const result = parseReviewFromContent(content);

      expect(result).not.toBeNull();
      expect(result!.action).toBe('final_review');
      expect(result!.summary).toBe('OK');
    });

    it('should parse raw JSON with overallScore', () => {
      const content = '{"overallScore": "comment", "summary": "Looks fine"}';
      const result = parseReviewFromContent(content);

      expect(result).not.toBeNull();
      expect(result!.overallScore).toBe('comment');
    });
  });

  describe('invalid input', () => {
    it('should return null for plain text', () => {
      expect(parseReviewFromContent('This is just plain text')).toBeNull();
    });

    it('should return null for empty string', () => {
      expect(parseReviewFromContent('')).toBeNull();
    });

    it('should return null for JSON without action or overallScore', () => {
      const content = '{"someKey": "someValue"}';
      expect(parseReviewFromContent(content)).toBeNull();
    });

    it('should return null for invalid JSON', () => {
      expect(parseReviewFromContent('{invalid}')).toBeNull();
    });

    it('should return null for code block with non-review JSON', () => {
      const content = '```json\n{"tool": "fetch_file", "reasoning": "need more info"}\n```';
      expect(parseReviewFromContent(content)).toBeNull();
    });
  });

  describe('priority of code block over raw', () => {
    it('should prefer JSON from code block over raw JSON', () => {
      const content = '```json\n{"action": "final_review", "overallScore": "approve"}\n```\n{"action": "final_review", "overallScore": "request_changes"}';
      const result = parseReviewFromContent(content);

      // Code block takes priority
      expect(result).not.toBeNull();
      expect(result!.overallScore).toBe('approve');
    });
  });
});

describe('buildReviewResult', () => {
  it('should build a complete ReviewResult from parsed data', () => {
    const parsed = {
      action: 'final_review',
      summary: 'The PR looks good overall.',
      overallScore: 'approve',
      comments: [
        {
          filePath: 'src/index.ts',
          line: 42,
          side: 'RIGHT',
          body: 'Consider using const here.',
          severity: 'info',
        },
      ],
    };
    const agentSteps: AgentStep[] = [
      {
        step: 'analyze',
        description: 'Analyzing PR',
        timestamp: new Date().toISOString(),
      },
    ];

    const result = buildReviewResult(parsed, agentSteps, 'test-model', 100);

    expect(result.summary).toBe('The PR looks good overall.');
    expect(result.overallScore).toBe('approve');
    expect(result.comments).toHaveLength(1);
    expect(result.comments[0].filePath).toBe('src/index.ts');
    expect(result.comments[0].line).toBe(42);
    expect(result.comments[0].side).toBe('RIGHT');
    expect(result.comments[0].body).toBe('Consider using const here.');
    expect(result.comments[0].severity).toBe('info');
    expect(result.modelUsed).toBe('test-model');
    expect(result.tokensUsed).toBe(100);
  });

  it('should default overallScore to "comment" when missing', () => {
    const parsed = {
      summary: 'Some summary',
    };
    const agentSteps: AgentStep[] = [];

    const result = buildReviewResult(parsed, agentSteps, 'model', 50);

    expect(result.overallScore).toBe('comment');
  });

  it('falls back to a deterministic summary when missing', () => {
    const parsed = {
      overallScore: 'approve',
    };
    const agentSteps: AgentStep[] = [];

    const result = buildReviewResult(parsed, agentSteps, 'model', 0);

    expect(result.summary).toContain('no issues found');
  });

  it('should default comments to empty array when missing', () => {
    const parsed = {
      overallScore: 'approve',
      summary: 'LGTM',
    };
    const agentSteps: AgentStep[] = [];

    const result = buildReviewResult(parsed, agentSteps, 'model', 0);

    expect(result.comments).toEqual([]);
  });

  it('should default comment fields to safe values', () => {
    const parsed = {
      overallScore: 'request_changes',
      summary: 'Fix needed',
      comments: [{}], // Missing all fields
    };
    const agentSteps: AgentStep[] = [];

    const result = buildReviewResult(parsed, agentSteps, 'model', 0);

    expect(result.comments).toHaveLength(1);
    expect(result.comments[0].filePath).toBe('');
    expect(result.comments[0].line).toBeNull();
    expect(result.comments[0].side).toBeNull();
    expect(result.comments[0].body).toBe('');
    expect(result.comments[0].severity).toBe('info');
  });

  it('should append a review step to agentSteps', () => {
    const parsed = {
      overallScore: 'approve',
      summary: 'OK',
      comments: [],
    };
    const agentSteps: AgentStep[] = [];

    buildReviewResult(parsed, agentSteps, 'model', 0);

    // buildReviewResult pushes a step to the agentSteps array
    expect(agentSteps).toHaveLength(1);
    expect(agentSteps[0].step).toBe('review');
    expect(agentSteps[0].description).toContain('approve');
    expect(agentSteps[0].timestamp).toBeTruthy();
  });

  it('should include the review step in the returned agentSteps', () => {
    const parsed = {
      overallScore: 'request_changes',
      summary: 'Needs fixes',
      comments: [{ filePath: 'a.ts', line: 1, body: 'error', severity: 'error' }],
    };
    const existingStep: AgentStep = {
      step: 'analyze',
      description: 'Analyzed PR',
      timestamp: new Date().toISOString(),
    };
    const agentSteps: AgentStep[] = [existingStep];

    const result = buildReviewResult(parsed, agentSteps, 'model', 42);

    expect(result.agentSteps).toHaveLength(2);
    expect(result.agentSteps[0].step).toBe('analyze');
    expect(result.agentSteps[1].step).toBe('review');
  });

  it('should handle multiple comments with partial data', () => {
    const parsed = {
      overallScore: 'comment',
      summary: 'Mixed feedback',
      comments: [
        { filePath: 'a.ts', body: 'Issue 1', severity: 'warning' },
        { filePath: 'b.ts', line: 10, body: 'Issue 2', side: 'LEFT' },
      ],
    };
    const agentSteps: AgentStep[] = [];

    const result = buildReviewResult(parsed, agentSteps, 'model', 200);

    expect(result.comments).toHaveLength(2);
    // First comment: line and side default to null
    expect(result.comments[0].line).toBeNull();
    expect(result.comments[0].side).toBeNull();
    expect(result.comments[0].severity).toBe('warning');
    // Second comment: severity defaults to 'info'
    expect(result.comments[1].severity).toBe('info');
    expect(result.comments[1].side).toBe('LEFT');
  });

  it('should describe comment count in the review step', () => {
    const parsed = {
      overallScore: 'request_changes',
      summary: 'Issues found',
      comments: [
        { filePath: 'a.ts', body: 'fix this' },
        { filePath: 'b.ts', body: 'and this' },
        { filePath: 'c.ts', body: 'also this' },
      ],
    };
    const agentSteps: AgentStep[] = [];

    buildReviewResult(parsed, agentSteps, 'model', 300);

    expect(agentSteps[0].description).toContain('3 comment(s)');
  });
});
