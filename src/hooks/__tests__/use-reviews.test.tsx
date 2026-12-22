// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useReviews } from '@/hooks/use-reviews';

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as unknown as Response;
}

const basePayload = {
  reviews: [{ id: 'r1', prNumber: 1, prTitle: 'T', prAuthor: 'a', prUrl: 'u', status: 'completed' }],
  pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
  stats: { totalReviews: 1, approved: 1, changesRequested: 0, active: 0 },
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(basePayload)));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useReviews', () => {
  it('fetches reviews on mount with default params', async () => {
    const { result } = renderHook(() => useReviews());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.reviews).toHaveLength(1);
    expect(result.current.stats.totalReviews).toBe(1);

    const fetchMock = vi.mocked(global.fetch);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/reviews?page=1&limit=10');
  });

  it('includes status, score and search params when filters are set', async () => {
    const { result } = renderHook(() => useReviews());

    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.applyFilters({ score: 'approve' });
      result.current.setStatusFilter('active');
    });

    // Debounced search path
    act(() => {
      result.current.onSearchInputChange('refund');
    });

    await waitFor(() => {
      const last = vi.mocked(global.fetch).mock.calls.at(-1)![0] as string;
      expect(last).toContain('status=active');
      expect(last).toContain('score=approve');
      expect(last).toContain('q=refund');
    });
  });

  it('debounces the search input before hitting the API', async () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useReviews());
      await act(async () => {}); // let initial fetch settle

      act(() => {
        result.current.onSearchInputChange('hel');
      });
      act(() => {
        result.current.onSearchInputChange('hello world');
      });

      // No request fired yet beyond the initial one
      const callsBefore = vi.mocked(global.fetch).mock.calls.length;
      act(() => {
        vi.advanceTimersByTime(400);
      });

      await vi.waitFor(() => {
        const last = vi.mocked(global.fetch).mock.calls.at(-1)![0] as string;
        expect(last).toContain('q=hello+world');
      });
      expect(vi.mocked(global.fetch).mock.calls.length).toBe(callsBefore + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('clearAllFilters resets status, score, search and page', async () => {
    const { result } = renderHook(() => useReviews());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.applyFilters({ score: 'request_changes' });
      result.current.setStatusFilter('failed');
      result.current.onSearchInputChange('x');
      result.current.setPage(3);
    });
    await waitFor(() => expect(result.current.hasActiveFilters).toBe(true));

    act(() => {
      result.current.clearAllFilters();
    });

    expect(result.current.statusFilter).toBe('');
    expect(result.current.scoreFilter).toBe('');
    expect(result.current.searchInput).toBe('');
    expect(result.current.page).toBe(1);
    expect(result.current.hasActiveFilters).toBe(false);
  });

  it('reports hasActiveFilters only when a filter is set', async () => {
    const { result } = renderHook(() => useReviews());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.hasActiveFilters).toBe(false);

    act(() => {
      result.current.setScoreFilter('approve');
    });
    expect(result.current.hasActiveFilters).toBe(true);
  });
});
