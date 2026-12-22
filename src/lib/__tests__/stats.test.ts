import { describe, it, expect } from 'vitest';
import {
  bucketReviewsByDay,
  normalizeSeverityCounts,
  normalizeScoreCounts,
  normalizePlatformCounts,
} from '@/lib/stats';

/**
 * Unit tests for the /api/stats aggregation helpers.
 * These validate the pure shaping logic without making database calls.
 */

const NOW = new Date('2026-12-21T12:00:00.000Z');

describe('Stats aggregation helpers', () => {
  describe('bucketReviewsByDay', () => {
    it('produces exactly `days` continuous buckets ending today', () => {
      const result = bucketReviewsByDay([], 14, NOW);
      expect(result).toHaveLength(14);
      expect(result[13].date).toBe('2026-12-21');
      expect(result[0].date).toBe('2026-12-08');
    });

    it('starts all buckets at zero for empty input', () => {
      const result = bucketReviewsByDay([], 14, NOW);
      for (const day of result) {
        expect(day.count).toBe(0);
        expect(day.completed).toBe(0);
      }
    });

    it('assigns reviews to the correct day bucket', () => {
      const result = bucketReviewsByDay(
        [
          { createdAt: '2026-12-21T09:30:00.000Z', status: 'completed' },
          { createdAt: '2026-12-15T18:00:00.000Z', status: 'failed' },
        ],
        14,
        NOW
      );
      const today = result.find((d) => d.date === '2026-12-21');
      const mid = result.find((d) => d.date === '2026-12-15');
      expect(today).toMatchObject({ count: 1, completed: 1 });
      expect(mid).toMatchObject({ count: 1, completed: 0 });
    });

    it('aggregates multiple reviews on the same day', () => {
      const result = bucketReviewsByDay(
        [
          { createdAt: '2026-12-21T01:00:00.000Z', status: 'completed' },
          { createdAt: '2026-12-21T05:00:00.000Z', status: 'completed' },
          { createdAt: '2026-12-21T07:00:00.000Z', status: 'reviewing' },
        ],
        14,
        NOW
      );
      const today = result.find((d) => d.date === '2026-12-21');
      expect(today?.count).toBe(3);
      expect(today?.completed).toBe(2);
    });

    it('ignores reviews outside the window', () => {
      const result = bucketReviewsByDay(
        [{ createdAt: '2026-01-01T00:00:00.000Z', status: 'completed' }],
        14,
        NOW
      );
      const total = result.reduce((sum, d) => sum + d.count, 0);
      expect(total).toBe(0);
    });

    it('ignores invalid dates', () => {
      const result = bucketReviewsByDay([{ createdAt: 'not-a-date', status: 'completed' }], 14, NOW);
      const total = result.reduce((sum, d) => sum + d.count, 0);
      expect(total).toBe(0);
    });

    it('falls back to 14 days for invalid window sizes', () => {
      expect(bucketReviewsByDay([], 0, NOW)).toHaveLength(14);
      expect(bucketReviewsByDay([], 91, NOW)).toHaveLength(14);
      expect(bucketReviewsByDay([], NaN, NOW)).toHaveLength(14);
    });

    it('accepts Date objects as well as ISO strings', () => {
      const result = bucketReviewsByDay(
        [{ createdAt: new Date('2026-12-21T08:00:00.000Z'), status: 'pending' }],
        14,
        NOW
      );
      const today = result.find((d) => d.date === '2026-12-21');
      expect(today?.count).toBe(1);
    });
  });

  describe('normalizeSeverityCounts', () => {
    it('returns fixed severity order with zero counts preserved', () => {
      const result = normalizeSeverityCounts([{ severity: 'error', _count: 3 }]);
      expect(result).toEqual([
        { severity: 'critical', count: 0 },
        { severity: 'error', count: 3 },
        { severity: 'warning', count: 0 },
        { severity: 'info', count: 0 },
      ]);
    });

    it('groups null severities as unknown and drops zero unknowns', () => {
      const result = normalizeSeverityCounts([
        { severity: null, _count: 2 },
        { severity: 'info', _count: 1 },
      ]);
      expect(result).toContainEqual({ severity: 'unknown', count: 2 });
      expect(result).toContainEqual({ severity: 'info', count: 1 });
      // 'unknown' must be last
      expect(result[result.length - 1].severity).toBe('unknown');
    });

    it('handles object-shaped _count from Prisma groupBy', () => {
      const result = normalizeSeverityCounts([
        { severity: 'warning', _count: { _all: 5 } as unknown as Record<string, number> },
      ]);
      expect(result).toContainEqual({ severity: 'warning', count: 5 });
    });

    it('sums duplicate severity rows', () => {
      const result = normalizeSeverityCounts([
        { severity: 'error', _count: 2 },
        { severity: 'error', _count: 4 },
      ]);
      expect(result).toContainEqual({ severity: 'error', count: 6 });
    });
  });

  describe('normalizeScoreCounts', () => {
    it('maps scores and excludes empty buckets', () => {
      const result = normalizeScoreCounts([
        { overallScore: 'approve', _count: 2 },
        { overallScore: null, _count: 1 },
        { overallScore: 'request_changes', _count: 1 },
      ]);
      expect(result).toEqual([
        { severity: 'approve', count: 2 },
        { severity: 'request_changes', count: 1 },
        { severity: 'none', count: 1 },
      ]);
    });

    it('omits buckets with zero count', () => {
      const result = normalizeScoreCounts([{ overallScore: 'comment', _count: 0 }]);
      expect(result).toEqual([]);
    });
  });

  describe('normalizePlatformCounts', () => {
    it('sorts platforms by count descending', () => {
      const result = normalizePlatformCounts([
        { platform: 'gitlab', _count: 2 },
        { platform: 'github', _count: 5 },
      ]);
      expect(result).toEqual([
        { severity: 'github', count: 5 },
        { severity: 'gitlab', count: 2 },
      ]);
    });

    it('treats null platform as unknown', () => {
      const result = normalizePlatformCounts([{ platform: null, _count: 1 }]);
      expect(result).toEqual([{ severity: 'unknown', count: 1 }]);
    });
  });
});
