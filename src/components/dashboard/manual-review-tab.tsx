'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  GitPullRequest,
  CheckCircle,
  Zap,
  Eye,
  Loader2,
  FileCode,
  ArrowRight,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import type { AppView } from '@/components/layout/sidebar';

interface ManualReviewTabProps {
  onReviewTriggered: () => void;
  onNavigate: (view: AppView) => void;
}

export function ManualReviewTab({ onReviewTriggered, onNavigate }: ManualReviewTabProps) {
  const [triggerOwner, setTriggerOwner] = useState('');
  const [triggerRepo, setTriggerRepo] = useState('');
  const [triggerPr, setTriggerPr] = useState('');
  const [platform, setPlatform] = useState<'github' | 'gitlab'>('github');
  const [triggering, setTriggering] = useState(false);
  const [triggerResult, setTriggerResult] = useState<{ message: string; reviewId: string } | null>(null);

  const triggerReview = async () => {
    if (!triggerOwner || !triggerRepo || !triggerPr) {
      toast.error('Please fill in all fields');
      return;
    }
    setTriggering(true);
    setTriggerResult(null);
    try {
      const res = await fetch('/api/reviews/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: triggerOwner,
          repo: triggerRepo,
          prNumber: Number(triggerPr),
          platform,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setTriggerResult(data);
        toast.success('Review started! It will appear in the dashboard shortly.');
        onReviewTriggered();
      } else {
        toast.error(data.error || 'Failed to trigger review');
      }
    } catch {
      toast.error('Failed to trigger review');
    } finally {
      setTriggering(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Card className="card-highlight border-border/80 bg-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <GitPullRequest className="h-4 w-4" />
            </span>
            Trigger Manual Review
          </CardTitle>
          <CardDescription>
            Enter the repository and PR/MR details to start an AI-powered code review
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="platform">Platform</Label>
            <Select value={platform} onValueChange={(v) => setPlatform(v as 'github' | 'gitlab')}>
              <SelectTrigger id="platform">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="github">GitHub</SelectItem>
                <SelectItem value="gitlab">GitLab</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="owner">Repository Owner</Label>
            <Input
              id="owner"
              placeholder={platform === 'gitlab' ? 'e.g. myorg/subgroup' : 'e.g. facebook'}
              value={triggerOwner}
              onChange={(e) => setTriggerOwner(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="repo">Repository Name</Label>
            <Input
              id="repo"
              placeholder="e.g. react"
              value={triggerRepo}
              onChange={(e) => setTriggerRepo(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pr">{platform === 'gitlab' ? 'MR' : 'PR'} Number</Label>
            <Input
              id="pr"
              type="number"
              placeholder="e.g. 12345"
              value={triggerPr}
              onChange={(e) => setTriggerPr(e.target.value)}
            />
          </div>
          <Button
            className="w-full gap-2"
            onClick={triggerReview}
            disabled={triggering}
          >
            {triggering ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Starting Review...
              </>
            ) : (
              <>
                <Zap className="h-4 w-4" />
                Start Review
              </>
            )}
          </Button>
        </CardContent>
      </Card>

      <Card className="card-highlight border-border/80 bg-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <Eye className="h-4 w-4" />
            </span>
            Review Result
          </CardTitle>
          <CardDescription>
            {triggerResult
              ? 'Review has been submitted for processing'
              : 'Results will appear here after triggering a review'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {triggering ? (
            <div className="flex flex-col items-center justify-center py-12">
              <div className="relative">
                <div className="h-16 w-16 animate-spin rounded-full border-4 border-muted border-t-primary" />
                <GitPullRequest className="absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 text-primary" />
              </div>
              <p className="mt-4 text-sm text-muted-foreground">
                Fetching {platform === 'gitlab' ? 'MR' : 'PR'} diff and running AI review...
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                This may take a minute for large {platform === 'gitlab' ? 'merge requests' : 'pull requests'}
              </p>
            </div>
          ) : triggerResult ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              className="space-y-4"
            >
              <div className="flex items-center gap-3 rounded-lg border border-primary/30 bg-primary/10 p-4">
                <CheckCircle className="h-8 w-8 shrink-0 text-primary" />
                <div>
                  <p className="font-medium text-primary">Review Started Successfully</p>
                  <p className="font-mono text-xs text-muted-foreground">
                    Review ID: {triggerResult.reviewId}
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                The review is being processed. Head to the dashboard to monitor progress and see
                results as they arrive.
              </p>
              <Button
                variant="outline"
                className="w-full gap-2"
                onClick={() => {
                  onReviewTriggered();
                  onNavigate('dashboard');
                }}
              >
                Go to Dashboard
                <ArrowRight className="h-4 w-4" />
              </Button>
            </motion.div>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="glow-primary mb-4 rounded-full bg-primary/10 p-4 text-primary">
                <FileCode className="h-8 w-8" />
              </div>
              <p className="text-sm text-muted-foreground">
                Fill in the form and trigger a review<br />
                to see results here
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
