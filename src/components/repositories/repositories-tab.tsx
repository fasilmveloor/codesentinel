'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  RefreshCw,
  Search,
  Power,
  PowerOff,
  Trash2,
  Inbox,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { StatusBadge, ScoreBadge } from '@/components/badges';
import { timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';

interface RepoRecord {
  id: string;
  platform: string;
  fullName: string;
  owner: string;
  name: string;
  installationId: number | null;
  gitlabHost: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  reviewCount: number;
  lastReview: { createdAt: string; status: string; overallScore: string | null } | null;
}

interface ReposResponse {
  repositories: RepoRecord[];
  stats: { total: number; active: number; totalReviews: number };
}

export function RepositoriesTab() {
  const [data, setData] = useState<ReposResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RepoRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [query, setQuery] = useState('');

  const fetchRepos = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/repositories');
      if (res.status === 401) {
        window.location.href = '/auth/login';
        return;
      }
      const json = await res.json();
      setData(json);
    } catch {
      toast.error('Failed to fetch repositories');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRepos();
  }, [fetchRepos]);

  const handleToggle = async (repo: RepoRecord) => {
    setTogglingId(repo.id);
    try {
      const res = await fetch(`/api/repositories/${repo.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !repo.isActive }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Failed to update repository');
        return;
      }
      toast.success(json.message || 'Repository updated');
      fetchRepos();
    } catch {
      toast.error('Failed to update repository');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/repositories/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Failed to delete repository');
        return;
      }
      toast.success('Repository deleted');
      setDeleteTarget(null);
      fetchRepos();
    } catch {
      toast.error('Failed to delete repository');
    } finally {
      setDeleting(false);
    }
  };

  const filtered = (data?.repositories || []).filter((r) =>
    r.fullName.toLowerCase().includes(query.trim().toLowerCase())
  );

  const PlatformChip = ({ platform }: { platform: string }) => (
    <span
      className="inline-flex h-6 items-center rounded border border-border bg-muted/50 px-1.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
      title={platform}
    >
      {platform === 'gitlab' ? 'GL' : platform === 'github' ? 'GH' : platform.slice(0, 2)}
    </span>
  );

  return (
    <div className="space-y-6">
      {/* Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="card-highlight border-border/80 bg-card p-5">
          <p className="text-[13px] font-medium text-muted-foreground">Repositories</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">
            {data?.stats.total ?? '—'}
          </p>
        </Card>
        <Card className="card-highlight border-border/80 bg-card p-5">
          <p className="text-[13px] font-medium text-muted-foreground">Active</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight text-emerald-400">
            {data?.stats.active ?? '—'}
          </p>
        </Card>
        <Card className="card-highlight border-border/80 bg-card p-5">
          <p className="text-[13px] font-medium text-muted-foreground">Total Reviews</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">
            {data?.stats.totalReviews ?? '—'}
          </p>
        </Card>
      </div>

      <Card className="card-highlight border-border/80 bg-card">
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Repositories</CardTitle>
              <CardDescription>
                Repositories discovered via webhooks or manual reviews. Deactivate to pause
                reviews without losing history.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter repositories…"
                  className="h-8 border-border/80 bg-muted/40 pl-8 pr-3 text-xs"
                  aria-label="Filter repositories"
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={fetchRepos}
                disabled={loading}
                className="gap-2"
              >
                <RefreshCw className={loading ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
                <span className="hidden sm:inline">Refresh</span>
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="flex items-center gap-4">
                  <Skeleton className="h-4 w-6" />
                  <Skeleton className="h-4 flex-1" />
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="relative overflow-hidden rounded-lg border border-dashed border-border/80 py-14 text-center">
              <div className="pointer-events-none absolute inset-0 bg-grid-dots opacity-40" />
              <div className="relative">
                <div className="glow-primary mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15">
                  <Inbox className="h-6 w-6 text-primary" />
                </div>
                <h3 className="mb-1 font-medium">
                  {query ? 'No matching repositories' : 'No repositories yet'}
                </h3>
                <p className="mx-auto max-w-sm text-sm text-muted-foreground">
                  {query
                    ? 'Try a different search term.'
                    : 'Repositories appear here automatically after the first webhook delivery or manual review.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Repository</TableHead>
                    <TableHead className="text-center">Reviews</TableHead>
                    <TableHead>Last Review</TableHead>
                    <TableHead>Added</TableHead>
                    <TableHead className="text-center">Active</TableHead>
                    <TableHead className="w-16 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((repo) => (
                    <TableRow
                      key={repo.id}
                      className={cn(
                        'border-border/60 transition-colors hover:bg-accent/60',
                        !repo.isActive && 'opacity-60'
                      )}
                    >
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <PlatformChip platform={repo.platform} />
                          <div className="min-w-0">
                            <p className="max-w-[240px] truncate font-mono text-sm font-medium">
                              {repo.fullName}
                            </p>
                            {repo.gitlabHost && (
                              <p className="text-[11px] text-muted-foreground">
                                {(() => {
                                  try {
                                    return new URL(repo.gitlabHost).host;
                                  } catch {
                                    return repo.gitlabHost;
                                  }
                                })()}
                              </p>
                            )}
                            {repo.installationId && (
                              <p className="text-[11px] text-muted-foreground">
                                GitHub App #{repo.installationId}
                              </p>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <span className="inline-flex h-6 min-w-8 items-center justify-center rounded-md bg-muted/60 px-2 text-xs tabular-nums text-muted-foreground">
                          {repo.reviewCount}
                        </span>
                      </TableCell>
                      <TableCell>
                        {repo.lastReview ? (
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-2">
                              <StatusBadge status={repo.lastReview.status} />
                              <ScoreBadge score={repo.lastReview.overallScore} />
                            </div>
                            <span className="text-[11px] text-muted-foreground">
                              {timeAgo(repo.lastReview.createdAt)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {timeAgo(repo.createdAt)}
                      </TableCell>
                      <TableCell className="text-center">
                        <Switch
                          checked={repo.isActive}
                          disabled={togglingId === repo.id}
                          onCheckedChange={() => handleToggle(repo)}
                          aria-label={`${repo.isActive ? 'Deactivate' : 'Activate'} ${repo.fullName}`}
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => handleToggle(repo)}
                            disabled={togglingId === repo.id}
                            title={repo.isActive ? 'Deactivate' : 'Activate'}
                            aria-label={`${repo.isActive ? 'Deactivate' : 'Activate'} ${repo.fullName}`}
                            className="rounded-md p-1.5 text-muted-foreground/70 transition-colors hover:bg-accent hover:text-foreground"
                          >
                            {repo.isActive ? (
                              <PowerOff className="h-3.5 w-3.5" />
                            ) : (
                              <Power className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            onClick={() => setDeleteTarget(repo)}
                            disabled={repo.reviewCount > 0}
                            title={
                              repo.reviewCount > 0
                                ? 'Has review history — deactivate instead'
                                : 'Delete repository'
                            }
                            aria-label={`Delete ${repo.fullName}`}
                            className="rounded-md p-1.5 text-muted-foreground/70 transition-colors hover:bg-destructive/15 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.fullName}?</AlertDialogTitle>
            <AlertDialogDescription>
              This only removes the repository record from CodeSentinel. Repositories with review
              history cannot be deleted — deactivate them instead to keep the history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                handleDelete();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
