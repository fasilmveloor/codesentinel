'use client';

import { useState } from 'react';
import { DashboardTab } from '@/components/dashboard/dashboard-tab';
import { ManualReviewTab } from '@/components/dashboard/manual-review-tab';
import { SettingsTab } from '@/components/settings/settings-tab';
import { RepositoriesTab } from '@/components/repositories/repositories-tab';
import { BudgetBanner } from '@/components/dashboard/budget-banner';
import { Sidebar, type AppView } from '@/components/layout/sidebar';
import { Topbar } from '@/components/layout/topbar';
import { Footer } from '@/components/layout/footer';
import { useReviews } from '@/hooks/use-reviews';
import { useStats } from '@/hooks/use-stats';

export default function Home() {
  const [view, setView] = useState<AppView>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const {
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
  } = useReviews();

  const { stats: chartData, refreshStats } = useStats();

  const refreshAll = async () => {
    await fetchReviews();
    refreshStats();
  };

  const navigate = (next: AppView) => {
    setView(next);
    setMobileNavOpen(false);
    if (next === 'dashboard') {
      // Refresh data so the dashboard is never stale when returning to it
      refreshAll();
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      window.location.href = '/auth/login';
    } catch {
      window.location.href = '/auth/login';
    }
  };

  return (
    <div className="flex min-h-screen">
      <Sidebar
        current={view}
        onNavigate={navigate}
        onLogout={handleLogout}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          view={view}
          onRefresh={refreshAll}
          refreshing={loading}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {view === 'dashboard' && (
            <div className="space-y-6">
              <BudgetBanner budget={chartData.budget} />
              <DashboardTab
                reviews={reviews}
                loading={loading}
                page={page}
                totalPages={totalPages}
                statusFilter={statusFilter}
                scoreFilter={scoreFilter}
                searchInput={searchInput}
                stats={stats}
                setPage={setPage}
                setStatusFilter={setStatusFilter}
                setScoreFilter={setScoreFilter}
                onSearchInputChange={onSearchInputChange}
                applyFilters={applyFilters}
                clearAllFilters={clearAllFilters}
                hasActiveFilters={hasActiveFilters}
                fetchReviews={fetchReviews}
                chartData={chartData}
                onNavigate={navigate}
              />
            </div>
          )}

          {view === 'repositories' && <RepositoriesTab />}

          {view === 'trigger' && (
            <ManualReviewTab onReviewTriggered={refreshAll} onNavigate={navigate} />
          )}

          {view === 'settings' && <SettingsTab onLogout={handleLogout} />}
        </main>

        <Footer />
      </div>
    </div>
  );
}
