'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  GitPullRequest,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Trash2,
  CheckCircle,
  FileCode2,
  ArrowLeft,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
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
import { StatusBadge, ScoreBadge, SeverityBadge } from '@/components/badges';
import { ReasoningTrace } from '@/components/reasoning-trace';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ReviewDetail, ReviewComment } from '@/types';

const SEVERITY_ACCENT: Record<string, string> = {
  critical: 'border-l-red-500',
  error: 'border-l-orange-500',
  warning: 'border-l-amber-500',
  info: 'border-l-sky-500',
};

function CommentCard({ comment, index }: { comment: ReviewComment; index: number }) {
  return (
    <motion.div
      key={comment.id}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.05, 0.4) }}
      className={cn(
        'space-y-2 rounded-lg border border-border/70 border-l-2 bg-card p-4',
        SEVERITY_ACCENT[comment.severity || ''] || 'border-l-muted-foreground/40'
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge severity={comment.severity} />
        <code className="flex items-center gap-1.5 rounded bg-muted/70 px-2 py-0.5 font-mono text-xs text-muted-foreground">
          <FileCode2 className="h-3 w-3" />
          {comment.filePath}
        </code>
        {comment.line && (
          <span className="font-mono text-xs text-muted-foreground">
            :{comment.line}
            {comment.side === 'LEFT' ? ' (old)' : comment.side === 'RIGHT' ? ' (new)' : ''}
          </span>
        )}
      </div>
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">{comment.body}</p>
    </motion.div>
  );
}

export default function ReviewDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const reviewId = params?.id;

  const [review, setReview] = useState<ReviewDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [rerunning, setRerunning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const fetchReview = useCallback(async () => {
    if (!reviewId) return;
    try {
      const res = await fetch(`/api/reviews/${reviewId}`);
      if (res.status === 401) {
        window.location.href = '/auth/login';
        return;
      }
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      const data = await res.json();
      setReview(data.review);
    } catch {
      toast.error('Failed to fetch review details');
    } finally {
      setLoading(false);
    }
  }, [reviewId]);

  useEffect(() => {
    fetchReview();
  }, [fetchReview]);

  // Poll while the review is in flight so the page updates itself
  const isActive = review?.status === 'pending' || review?.status === 'reviewing';
  useEffect(() => {
    if (!isActive) return;
    const interval = setInterval(fetchReview, 5000);
    return () => clearInterval(interval);
  }, [isActive, fetchReview]);

  const handleRerun = async () => {
    if (!reviewId) return;
    setRerunning(true);
    try {
      const res = await fetch(`/api/reviews/${reviewId}/rerun`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to start re-review');
        return;
      }
      toast.success('Re-review started');
      if (data.reviewId) {
        router.push(`/reviews/${data.reviewId}`);
      } else {
        fetchReview();
      }
    } catch {
      toast.error('Failed to start re-review');
    } finally {
      setRerunning(false);
    }
  };

  const handleDelete = async () => {
    if (!reviewId) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/reviews/${reviewId}`, { method: 'DELETE' });
      if (!res.ok) {
        toast.error('Failed to delete review');
        return;
      }
      toast.success('Review deleted');
      router.push('/');
    } catch {
      toast.error('Failed to delete review');
    } finally {
      setDeleting(false);
      setDeleteOpen(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-8 sm:px-6">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-9 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  }

  if (notFound || !review) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col items-center px-4 py-24 text-center sm:px-6">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-muted">
          <GitPullRequest className="h-6 w-6 text-muted-foreground" />
        </div>
        <h1 className="mb-1 text-lg font-semibold">Review not found</h1>
        <p className="mb-6 text-sm text-muted-foreground">
          It may have been deleted, or the link is incorrect.
        </p>
        <Button asChild variant="outline" className="gap-2">
          <Link href="/">
            <ArrowLeft className="h-4 w-4" /> Back to dashboard
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      {/* Breadcrumb */}
      <Button asChild variant="ghost" size="sm" className="-ml-2 gap-1.5 text-muted-foreground hover:text-foreground">
        <Link href="/">
          <ArrowLeft className="h-3.5 w-3.5" />
          Dashboard
        </Link>
      </Button>

      {/* Header */}
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <GitPullRequest className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h1 className="flex items-baseline gap-2 text-xl font-semibold tracking-tight">
                <span className="font-mono text-primary">#{review.prNumber}</span>
                <span className="truncate">{review.prTitle}</span>
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground">
                <span className="rounded border border-border bg-muted/50 px-2 py-0.5 font-mono">
                  {review.repository?.fullName}
                </span>
                {review.platform && (
                  <span className="rounded border border-border bg-muted/50 px-2 py-0.5 capitalize">
                    {review.platform}
                  </span>
                )}
                <span>
                  by <strong className="font-medium text-foreground/90">{review.prAuthor}</strong>
                </span>
                <StatusBadge status={review.status} />
                <ScoreBadge score={review.overallScore} />
                <span>{formatDate(review.createdAt)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchReview}
            className="gap-1.5"
            disabled={isActive}
          >
            {isActive ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Refresh
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleRerun}
            disabled={rerunning || isActive}
            className="gap-1.5"
            title={isActive ? 'Review still in progress' : 'Run a fresh AI review for this pull request'}
          >
            <RotateCcw className={cn('h-3.5 w-3.5', rerunning && 'animate-spin')} />
            Re-run Review
          </Button>

          <a
            href={review.prUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-transparent px-3 text-xs font-medium transition-colors hover:bg-accent hover:text-foreground"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            View on {review.platform === 'gitlab' ? 'GitLab' : 'GitHub'}
          </a>

          <div className="flex-1" />

          <Button
            variant="destructive"
            size="sm"
            onClick={() => setDeleteOpen(true)}
            className="gap-1.5"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </Button>
        </div>
      </div>

      {/* Body */}
      <div className="space-y-5 pb-8">
        {/* Summary */}
        {review.summary && (
          <div className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              AI Summary
            </h2>
            <div className="card-highlight whitespace-pre-wrap rounded-lg border border-border/70 bg-muted/40 p-4 text-sm leading-relaxed text-foreground/90">
              {review.summary}
            </div>
          </div>
        )}

        {/* Reasoning Trace */}
        <ReasoningTrace
          agentStepsJson={review.agentSteps}
          modelUsed={review.modelUsed}
          tokensUsed={review.tokensUsed}
        />

        {/* Findings */}
        {review.comments && review.comments.length > 0 ? (
          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Review Findings ({review.comments.length})
            </h2>
            {review.comments.map((comment, idx) => (
              <CommentCard key={comment.id} comment={comment} index={idx} />
            ))}
          </div>
        ) : review.status === 'completed' ? (
          <div className="flex flex-col items-center rounded-lg border border-dashed border-border/70 py-10">
            <CheckCircle className="mb-2 h-8 w-8 text-primary" />
            <p className="text-sm text-muted-foreground">No issues found — clean review!</p>
          </div>
        ) : null}
      </div>

      {/* Delete confirmation */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this review?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes review #{review.prNumber} and all its findings from the
              dashboard. The review posted on {review.platform === 'gitlab' ? 'GitLab' : 'GitHub'} is
              not affected.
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
              {deleting ? 'Deleting…' : 'Delete Review'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
