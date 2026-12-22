'use client';

import { useState } from 'react';
import { Webhook, Copy, CheckCircle2, CircleDashed, CircleAlert } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { AppConfig } from '@/types';

interface WebhookSetupCardProps {
  config: AppConfig | null;
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API can be unavailable (insecure context); fall back to selecting nothing
      setCopied(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md border border-border/80 bg-muted/50 px-3 py-2 font-mono text-xs text-foreground/90">
          {value}
        </code>
        <Button variant="outline" size="sm" onClick={copy} className="h-9 gap-1.5 shrink-0">
          {copied ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" /> Copy
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

function StatusDot({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-lg border px-3 py-2 text-xs',
        ok
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
          : 'border-border bg-muted/40 text-muted-foreground'
      )}
    >
      {ok ? (
        <CheckCircle2 className="h-3.5 w-3.5" />
      ) : (
        <CircleDashed className="h-3.5 w-3.5" />
      )}
      {label}
    </div>
  );
}

/**
 * Webhook setup helper: shows the exact payload URLs to register on
 * GitHub/GitLab, the events CodeSentinel consumes, and whether the required
 * credentials are configured yet.
 */
export function WebhookSetupCard({ config }: WebhookSetupCardProps) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-instance.example.com';

  const githubUrl = `${origin}/api/webhook`;
  const gitlabUrl = `${origin}/api/webhook/gitlab`;

  const githubReady = Boolean(config?.hasToken || config?.hasGitHubApp);
  const githubSecretReady = Boolean(config?.hasSecret);
  const gitlabReady = Boolean(config?.hasGitLabToken);
  const gitlabSecretReady = Boolean(config?.hasGitLabWebhookSecret);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Webhook className="h-5 w-5" />
          Webhook Setup
        </CardTitle>
        <CardDescription>
          Point your repositories at these endpoints. CodeSentinel verifies every delivery
          signature, deduplicates by delivery id and answers /-commands in PR comments.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* GitHub */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold">GitHub</h4>
            <div className="flex gap-2">
              <StatusDot ok={githubReady} label={config?.hasGitHubApp ? 'App installed' : 'Token set'} />
              <StatusDot ok={githubSecretReady} label="Secret set" />
            </div>
          </div>
          <CopyField label="Payload URL" value={githubUrl} />
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-border/70 bg-muted/30 p-3 text-xs text-muted-foreground">
              <p className="mb-1 font-medium text-foreground/80">Content type</p>
              application/json
            </div>
            <div className="rounded-lg border border-border/70 bg-muted/30 p-3 text-xs text-muted-foreground">
              <p className="mb-1 font-medium text-foreground/80">Events</p>
              pull_request · issue_comment · pull_request_review_comment
            </div>
          </div>
          {!githubReady && (
            <p className="flex items-start gap-1.5 text-xs text-amber-400">
              <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Add a GitHub token (or install the GitHub App) in the card above — deliveries are
              rejected without credentials to fetch the diff.
            </p>
          )}
        </div>

        <div className="border-t border-border/60" />

        {/* GitLab */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold">GitLab</h4>
            <div className="flex gap-2">
              <StatusDot ok={gitlabReady} label="Token set" />
              <StatusDot ok={gitlabSecretReady} label="Secret set" />
            </div>
          </div>
          <CopyField label="Payload URL" value={gitlabUrl} />
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-border/70 bg-muted/30 p-3 text-xs text-muted-foreground">
              <p className="mb-1 font-medium text-foreground/80">Trigger</p>
              Merge request events · Note events
            </div>
            <div className="rounded-lg border border-border/70 bg-muted/30 p-3 text-xs text-muted-foreground">
              <p className="mb-1 font-medium text-foreground/80">Secret token</p>
              Same value as the GitLab Webhook Secret in Settings
            </div>
          </div>
          {!gitlabReady && (
            <p className="flex items-start gap-1.5 text-xs text-amber-400">
              <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Add a GitLab access token in the card above before wiring up MR webhooks.
            </p>
          )}
        </div>

        <p className="text-xs text-muted-foreground">
          After saving a secret here, use the same value in the platform webhook settings —
          otherwise signature verification fails with 401.
        </p>
      </CardContent>
    </Card>
  );
}
