'use client';

import { Menu, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from './theme-toggle';
import type { AppView } from './sidebar';

const VIEW_TITLES: Record<AppView, { title: string; description: string }> = {
  dashboard: {
    title: 'Dashboard',
    description: 'Review activity, findings and trends across your repositories',
  },
  repositories: {
    title: 'Repositories',
    description: 'Manage connected repositories and pause or resume reviews',
  },
  trigger: {
    title: 'Trigger Review',
    description: 'Run an AI review on any pull request or merge request',
  },
  settings: {
    title: 'Settings',
    description: 'Platform credentials, AI provider and merge protection',
  },
};

interface TopbarProps {
  view: AppView;
  onRefresh: () => void;
  refreshing?: boolean;
  onOpenMobileNav: () => void;
}

export function Topbar({ view, onRefresh, refreshing, onOpenMobileNav }: TopbarProps) {
  const meta = VIEW_TITLES[view];

  return (
    <header className="sticky top-0 z-30 border-b border-border/70 bg-background/80 backdrop-blur-md">
      <div className="flex items-center gap-4 px-4 py-3.5 sm:px-6">
        {/* Mobile nav trigger */}
        <Button
          variant="outline"
          size="icon"
          className="h-9 w-9 shrink-0 md:hidden"
          onClick={onOpenMobileNav}
          aria-label="Open navigation"
        >
          <Menu className="h-4 w-4" />
        </Button>

        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold tracking-tight">{meta.title}</h2>
          <p className="hidden truncate text-xs text-muted-foreground sm:block">{meta.description}</p>
        </div>

        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={refreshing}
            className="gap-2"
          >
            <RefreshCw className={refreshing ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
          <div className="hidden items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary sm:flex">
            <ShieldCheck className="h-3.5 w-3.5" />
            Admin
          </div>
        </div>
      </div>
    </header>
  );
}
