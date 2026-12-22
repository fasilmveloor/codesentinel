'use client';

import { ShieldCheck, LayoutDashboard, FolderGit2, Zap, Settings2, LogOut, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type AppView = 'dashboard' | 'repositories' | 'trigger' | 'settings';

interface NavItem {
  id: AppView;
  label: string;
  icon: React.ReactNode;
  hint: string;
}

const NAV_SECTIONS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Overview',
    items: [
      {
        id: 'dashboard',
        label: 'Dashboard',
        icon: <LayoutDashboard className="h-4 w-4" />,
        hint: 'Reviews, stats & trends',
      },
      {
        id: 'repositories',
        label: 'Repositories',
        icon: <FolderGit2 className="h-4 w-4" />,
        hint: 'Manage connected repos',
      },
    ],
  },
  {
    title: 'Actions',
    items: [
      {
        id: 'trigger',
        label: 'Trigger Review',
        icon: <Zap className="h-4 w-4" />,
        hint: 'Review a PR or MR on demand',
      },
    ],
  },
  {
    title: 'Configuration',
    items: [
      {
        id: 'settings',
        label: 'Settings',
        icon: <Settings2 className="h-4 w-4" />,
        hint: 'Tokens, AI provider, protection',
      },
    ],
  },
];

interface SidebarProps {
  current: AppView;
  onNavigate: (view: AppView) => void;
  onLogout: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function Sidebar({ current, onNavigate, onLogout, mobileOpen, onCloseMobile }: SidebarProps) {
  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-sidebar-border bg-sidebar transition-transform duration-200 md:sticky md:top-0 md:h-screen md:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        {/* Brand */}
        <div className="flex items-center gap-3 px-5 py-5">
          <div className="bg-primary glow-primary flex h-9 w-9 items-center justify-center rounded-lg">
            <ShieldCheck className="h-5 w-5 text-primary-foreground" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight">CodeSentinel</p>
            <p className="truncate text-[11px] text-muted-foreground">AI Code Review Agent</p>
          </div>
          <button
            className="ml-auto rounded-md p-1 text-muted-foreground hover:text-foreground md:hidden"
            onClick={onCloseMobile}
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
          {NAV_SECTIONS.map((section) => (
            <div key={section.title}>
              <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">
                {section.title}
              </p>
              <ul className="space-y-1">
                {section.items.map((item) => {
                  const active = current === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        onClick={() => onNavigate(item.id)}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
                          active
                            ? 'bg-primary/12 text-primary'
                            : 'text-foreground/80 hover:bg-accent hover:text-foreground'
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors',
                            active
                              ? 'bg-primary/20 text-primary'
                              : 'bg-muted text-muted-foreground group-hover:text-foreground'
                          )}
                        >
                          {item.icon}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{item.label}</span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {item.hint}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Footer */}
        <div className="border-t border-sidebar-border px-4 py-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="inline-flex h-1.5 w-1.5 rounded-full bg-primary" />
              <span className="font-mono">v0.3.0</span>
              <span className="text-muted-foreground/60">self-hosted</span>
            </div>
            <button
              onClick={onLogout}
              className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
