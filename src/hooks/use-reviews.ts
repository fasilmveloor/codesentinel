'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import type { Review } from '@/types';

export interface ReviewStats {
  totalReviews: number;
  approved: number;
  changesRequested: number;
  active: number;
}

const SEARCH_DEBOUNCE_MS = 350;

export function useReviews() {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [scoreFilter, setScoreFilter] = useState<string>('');
  // Immediate value for the input; `search` is the debounced value used in queries
  const [searchInput, setSearchInput] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [stats, setStats] = useState<ReviewStats>({ totalReviews: 0, approved: 0, changesRequested: 0, active: 0 });
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounce the search input before it hits the API
  const onSearchInputChange = useCallback((value: string) => {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setSearch(value.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const applyFilters = useCallback((next: { status?: string; score?: string }) => {
    if (next.status !== undefined) setStatusFilter(next.status);
    if (next.score !== undefined) setScoreFilter(next.score);
    setPage(1);
  }, []);

  const fetchReviews = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '10' });
      if (statusFilter) params.set('status', statusFilter);
      if (scoreFilter) params.set('score', scoreFilter);
      if (search) params.set('q', search);
      const res = await fetch(`/api/reviews?${params}`);
      if (res.status === 401) {
        window.location.href = '/auth/login';
        return;
      }
      const data = await res.json();
      setReviews(data.reviews || []);
      setTotalPages(data.pagination?.totalPages || 1);
      if (data.stats) setStats(data.stats);
    } catch {
      toast.error('Failed to fetch reviews');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, scoreFilter, search]);

  useEffect(() => {
    fetchReviews();
  }, [fetchReviews]);

  useEffect(() => {
    const hasActive = reviews.some((r) => r.status === 'pending' || r.status === 'reviewing');
    if (!hasActive) return;
    const interval = setInterval(() => {
      fetchReviews();
    }, 5000);
    return () => clearInterval(interval);
  }, [reviews, fetchReviews]);

  const hasActiveFilters = Boolean(statusFilter || scoreFilter || search);

  const clearAllFilters = useCallback(() => {
    setStatusFilter('');
    setScoreFilter('');
    setSearch('');
    setSearchInput('');
    setPage(1);
  }, []);

  return {
    reviews,
    loading,
    page,
    totalPages,
    statusFilter,
    scoreFilter,
    searchInput,
    setPage,
    setStatusFilter,
    setScoreFilter,
    onSearchInputChange,
    applyFilters,
    clearAllFilters,
    hasActiveFilters,
    fetchReviews,
    stats,
  };
}
