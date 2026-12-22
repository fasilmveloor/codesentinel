'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  GitPullRequest,
  CheckCircle,
  AlertTriangle,
  Loader2,
  ChevronRight,
  ExternalLink,
  Sparkles,
  Zap,
  Search,
  RotateCcw,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { StatusBadge, ScoreBadge } from '@/components/badges';
import { StatCard } from '@/components/stat-card';
import { ReviewActivityChart, SeverityChart } from '@/components/dashboard/charts';
import { timeAgo } from '@/lib/format';
import type { Review } from '@/types';
import type { ReviewStats } from '@/hooks/use-reviews';
import type { StatsData } from '@/hooks/use-stats';
import type { AppView } from '@/components/layout/sidebar';

interface DashboardTabProps {
  reviews: Review[];
  loading: boolean;
  page: number;
  totalPages: number;
  statusFilter: string;
  scoreFilter: string;
  searchInput: string;
  stats: ReviewStats;
  setPage: (page: number) => void;
  setStatusFilter: (filter: string) => void;
  setScoreFilter: (filter: string) => void;
  onSearchInputChange: (value: string) => void;
  applyFilters: (filters: { status?: string; score?: string }) => void;
  clearAllFilters: () => void;
  hasActiveFilters: boolean;
  fetchReviews: () => Promise<void>;
  chartData: StatsData;
  onNavigate: (view: AppView) => void;
}

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'pending', label: 'Pending' },
  { value: 'reviewing', label: 'Reviewing' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
];

function PlatformChip({ platform }: { platform?: string }) {
  return (
    <span
      className="inline-flex h-5 items-center rounded border border-border bg-muted/50 px-1.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
      title={platform || 'unknown platform'}
    >
      {platform === 'gitlab' ? 'GL' : platform === 'github' ? 'GH' : (platform || '??').slice(0, 2)}
    </span>
  );
}

export function DashboardTab({
  reviews,
  loading,
  page,
  totalPages,
  statusFilter,
  scoreFilter,
  searchInput,
  stats,
  setPage,
  setStatusFilter,
  setScoreFilter,
  onSearchInputChange,
  applyFilters,
  clearAllFilters,
  hasActiveFilters,
  fetchReviews,
  chartData,
  onNavigate,
}: DashboardTabProps) {
  const router = useRouter();
  const [rerunningId, setRerunningId] = useState<string | null>(null);

  const totalReviews = stats.totalReviews;
  const approved = stats.approved;
  const changesRequested = stats.changesRequested;
  const active = stats.active;
  const hasAnyData =
    chartData.severity.length > 0 || chartData.activity.some((d) => d.count > 0);
  const platformSummary = chartData.platforms
    .map((p) => `${p.count} ${p.severity}`)
    .join(' · ');

  const openReview = (reviewId: string) => router.push(`/reviews/${reviewId}`);

  const handleRerun = async (review: Review) => {
    setRerunningId(review.id);
    try {
      const res = await fetch(`/api/reviews/${review.id}/rerun`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to start re-review');
        return;
      }
      toast.success('Re-review started');
      if (data.reviewId) router.push(`/reviews/${data.reviewId}`);
      else fetchReviews();
    } catch {
      toast.error('Failed to start re-review');
    } finally {
      setRerunningId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Stats Cards — clickable filters */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          index={0}
          title="Total Reviews"
          value={totalReviews}
          icon={<GitPullRequest className="h-4 w-4" />}
          description="all time"
          tone="primary"
          onClick={() => {
            if (!hasActiveFilters) return;
            clearAllFilters();
          }}
          active={false}
          filterLabel="Clear all filters and show all reviews"
        />
        <StatCard
          index={1}
          title="Approved"
          value={approved}
          icon={<CheckCircle className="h-4 w-4" />}
          description="ready to merge"
          tone="emerald"
          onClick={() =>
            applyFilters(scoreFilter === 'approve' ? { score: '' } : { score: 'approve', status: '' })
          }
          active={scoreFilter === 'approve'}
          filterLabel="Filter reviews by approve verdict"
        />
        <StatCard
          index={2}
          title="Changes Requested"
          value={changesRequested}
          icon={<AlertTriangle className="h-4 w-4" />}
          description="needs attention"
          tone="red"
          onClick={() =>
            applyFilters(
              scoreFilter === 'request_changes'
                ? { score: '' }
                : { score: 'request_changes', status: '' }
            )
          }
          active={scoreFilter === 'request_changes'}
          filterLabel="Filter reviews by request_changes verdict"
        />
        <StatCard
          index={3}
          title="Active"
          value={active}
          icon={<Loader2 className={active > 0 ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />}
          description="in progress"
          tone="amber"
          pulse={active > 0}
          onClick={() =>
            applyFilters(statusFilter === 'active' ? { status: '' } : { status: 'active', score: '' })
          }
          active={statusFilter === 'active'}
          filterLabel="Filter reviews by in-progress status"
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ReviewActivityChart data={chartData.activity} />
        </div>
        <SeverityChart data={chartData.severity} />
      </div>

      {/* Reviews Table */}
      <Card className="card-highlight border-border/80 bg-card">
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Recent Reviews</CardTitle>
              <CardDescription>
                {platformSummary
                  ? `${totalReviews} reviews — ${platformSummary}`
                  : 'Click any row to open the full review page'}
              </CardDescription>
            </div>

            {/* Search */}
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchInput}
                onChange={(e) => onSearchInputChange(e.target.value)}
                placeholder="Search title, author, repo…"
                className="h-8 border-border/80 bg-muted/40 pl-8 pr-8 text-xs"
                aria-label="Search reviews"
              />
              {searchInput && (
                <button
                  onClick={() => onSearchInputChange('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Status filter — segmented control */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <div className="flex items-center rounded-lg border border-border/80 bg-muted/40 p-0.5">
              {STATUS_FILTERS.map((f) => (
                <button
                  key={f.value}
                  onClick={() => {
                    setStatusFilter(f.value);
                    setPage(1);
                  }}
                  className={
                    statusFilter === f.value
                      ? 'rounded-md bg-primary/15 px-2.5 py-1 text-xs font-medium text-primary shadow-sm'
                      : 'rounded-md px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground'
                  }
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Score filter chip (set by clicking stat cards) */}
            {scoreFilter && (
              <button
                onClick={() => {
                  setScoreFilter('');
                  setPage(1);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/20"
                aria-label={`Clear ${scoreFilter} filter`}
              >
                Verdict: {scoreFilter === 'approve' ? 'Approved' : 'Changes Requested'}
                <X className="h-3 w-3" />
              </button>
            )}

            {hasActiveFilters && (
              <button
                onClick={clearAllFilters}
                className="text-xs text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
              >
                Clear all
              </button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="flex items-center gap-4">
                  <Skeleton className="h-4 w-10" />
                  <Skeleton className="h-4 flex-1" />
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          ) : reviews.length === 0 ? (
            hasActiveFilters ? (
              /* No results for the current filter/search combination */
              <div className="relative overflow-hidden rounded-lg border border-dashed border-border/80 py-12 text-center">
                <div className="pointer-events-none absolute inset-0 bg-grid-dots opacity-40" />
                <div className="relative">
                  <Search className="mx-auto mb-3 h-6 w-6 text-muted-foreground" />
                  <h3 className="mb-1 font-medium">No matching reviews</h3>
                  <p className="mx-auto mb-4 max-w-sm text-sm text-muted-foreground">
                    Nothing matches the current search and filters.
                  </p>
                  <Button variant="outline" onClick={clearAllFilters} className="gap-2">
                    <X className="h-3.5 w-3.5" /> Clear filters
                  </Button>
                </div>
              </div>
            ) : (
              <div className="relative overflow-hidden rounded-lg border border-dashed border-border/80 py-14 text-center">
                <div className="pointer-events-none absolute inset-0 bg-grid-dots opacity-40" />
                <div className="relative">
                  <div className="glow-primary mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15">
                    <Sparkles className="h-6 w-6 text-primary" />
                  </div>
                  <h3 className="mb-1 font-medium">No reviews yet</h3>
                  <p className="mx-auto mb-5 max-w-sm text-sm text-muted-foreground">
                    Install the webhook on a repository, or run your first review right now —
                    CodeSentinel validates every finding against the actual diff.
                  </p>
                  <Button onClick={() => onNavigate('trigger')} className="gap-2">
                    <Zap className="h-4 w-4" /> Start a Review
                  </Button>
                </div>
              </div>
            )
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-14">PR</TableHead>
                      <TableHead>Change</TableHead>
                      <TableHead>Repository</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Verdict</TableHead>
                      <TableHead className="text-center">Findings</TableHead>
                      <TableHead className="text-right">Age</TableHead>
                      <TableHead className="w-10"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {reviews.map((review) => (
                      <TableRow
                        key={review.id}
                        className="group cursor-pointer border-border/60 transition-colors hover:bg-accent/60"
                        onClick={() => openReview(review.id)}
                      >
                        <TableCell className="font-mono text-sm text-primary">
                          #{review.prNumber}
                        </TableCell>
                        <TableCell>
                          <div className="flex max-w-[280px] items-center gap-1.5 truncate font-medium sm:max-w-[340px]">
                            <span className="truncate">{review.prTitle}</span>
                            <a
                              href={review.prUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title="Open pull request"
                              className="shrink-0 text-muted-foreground/0 transition-colors group-hover:text-muted-foreground hover:!text-primary"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </div>
                          <div className="text-xs text-muted-foreground">by {review.prAuthor}</div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <PlatformChip platform={review.platform} />
                            <span className="max-w-[180px] truncate font-mono text-xs text-muted-foreground">
                              {review.repository?.fullName || '—'}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={review.status} />
                        </TableCell>
                        <TableCell>
                          <ScoreBadge score={review.overallScore} />
                        </TableCell>
                        <TableCell className="text-center">
                          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-muted/60 px-1.5 text-xs tabular-nums text-muted-foreground">
                            {review._count?.comments || 0}
                          </span>
                        </TableCell>
                        <TableCell
                          className="whitespace-nowrap text-right text-xs text-muted-foreground"
                          title={new Date(review.createdAt).toLocaleString()}
                        >
                          {timeAgo(review.createdAt)}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1">
                            {review.status !== 'pending' && review.status !== 'reviewing' && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRerun(review);
                                }}
                                disabled={rerunningId === review.id}
                                title="Re-run this review"
                                aria-label={`Re-run review for PR ${review.prNumber}`}
                                className="rounded-md p-1.5 text-muted-foreground/60 opacity-0 transition-all hover:bg-accent hover:text-foreground group-hover:opacity-100 disabled:opacity-50"
                              >
                                <RotateCcw
                                  className={`h-3.5 w-3.5${rerunningId === review.id ? ' animate-spin' : ''}`}
                                />
                              </button>
                            )}
                            <ChevronRight className="h-4 w-4 text-muted-foreground/50 transition-colors group-hover:text-muted-foreground" />
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-4">
                  <p className="text-xs text-muted-foreground">
                    Page <span className="font-medium text-foreground">{page}</span> of{' '}
                    {totalPages}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage(page - 1)}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() => setPage(page + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
