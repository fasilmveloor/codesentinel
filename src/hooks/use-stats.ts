'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import type { TokenBudgetStatus } from '@/lib/budget';

export interface StatBucket {
  severity: string;
  count: number;
}

export interface ActivityDay {
  date: string;
  count: number;
  completed: number;
}

export interface StatsData {
  severity: StatBucket[];
  activity: ActivityDay[];
  platforms: StatBucket[];
  scores: StatBucket[];
  tokens: { total: number; average: number };
  budget: TokenBudgetStatus | null;
  generatedAt: string;
}

const EMPTY: StatsData = {
  severity: [],
  activity: [],
  platforms: [],
  scores: [],
  tokens: { total: 0, average: 0 },
  budget: null,
  generatedAt: new Date(0).toISOString(),
};

export function useStats() {
  const [stats, setStats] = useState<StatsData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);

  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch('/api/stats');
      if (res.status === 401) {
        window.location.href = '/auth/login';
        return;
      }
      if (!res.ok) throw new Error('stats request failed');
      const data = await res.json();
      if (mounted.current) setStats({ ...EMPTY, ...data });
    } catch {
      // Charts are supplementary — a failed stats fetch should not nag the user
      if (mounted.current) setStats(EMPTY);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    fetchStats();
    return () => {
      mounted.current = false;
    };
  }, [fetchStats]);

  return { stats, loading, refreshStats: fetchStats, toastError: () => toast.error('Failed to fetch stats') };
}
