'use client';

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import type { ActivityDay, StatBucket } from '@/hooks/use-stats';

/* Shared dark tooltip styling for recharts */
const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'oklch(0.21 0.013 180)',
  border: '1px solid oklch(0.95 0.01 170 / 12%)',
  borderRadius: 8,
  fontSize: 12,
  color: 'oklch(0.95 0.006 170)',
  padding: '8px 10px',
};

function formatDayLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/**
 * Review activity over the last 14 days (reviews per day + completed overlay).
 */
export function ReviewActivityChart({ data, loading }: { data: ActivityDay[]; loading?: boolean }) {
  return (
    <Card className="card-highlight border-border/80 bg-card">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">Review Activity</CardTitle>
        <CardDescription>Reviews created over the last 14 days</CardDescription>
      </CardHeader>
      <CardContent className="pt-2">
        {loading ? (
          <Skeleton className="h-[180px] w-full" />
        ) : (
          <div className="h-[180px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="activityFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="oklch(0.77 0.16 162)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="oklch(0.77 0.16 162)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="oklch(0.95 0.01 170 / 6%)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatDayLabel}
                  tick={{ fill: 'oklch(0.67 0.015 175)', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={24}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: 'oklch(0.67 0.015 175)', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={36}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  cursor={{ stroke: 'oklch(0.77 0.16 162 / 40%)' }}
                  labelFormatter={(label) => formatDayLabel(String(label))}
                  formatter={(value, name) => [
                    `${value} ${name === 'count' ? 'reviews' : 'completed'}`,
                    name === 'count' ? 'Created' : 'Completed',
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey="completed"
                  stroke="oklch(0.75 0.12 230)"
                  strokeWidth={1.5}
                  fill="none"
                  strokeDasharray="4 3"
                />
                <Area
                  type="monotone"
                  dataKey="count"
                  stroke="oklch(0.77 0.16 162)"
                  strokeWidth={2}
                  fill="url(#activityFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
        <div className="mt-2 flex items-center gap-4 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded bg-primary" /> Created
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0 w-4 border-t border-dashed border-sky-400" /> Completed
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

const SEVERITY_STYLE: Record<string, { bar: string; label: string }> = {
  critical: { bar: 'bg-red-500', label: 'text-red-400' },
  error: { bar: 'bg-orange-500', label: 'text-orange-400' },
  warning: { bar: 'bg-amber-500', label: 'text-amber-400' },
  info: { bar: 'bg-sky-500', label: 'text-sky-400' },
  unknown: { bar: 'bg-muted-foreground/40', label: 'text-muted-foreground' },
};

/**
 * Severity distribution of all review comments as horizontal meter bars.
 */
export function SeverityChart({ data, loading }: { data: StatBucket[]; loading?: boolean }) {
  const total = data.reduce((sum, d) => sum + d.count, 0);
  const max = Math.max(1, ...data.map((d) => d.count));

  return (
    <Card className="card-highlight border-border/80 bg-card">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium">Findings by Severity</CardTitle>
        <CardDescription>
          {total === 0 ? 'No findings recorded yet' : `${total} inline comments across all reviews`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3.5">
        {loading ? (
          <>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </>
        ) : data.length === 0 ? (
          <div className="flex h-[110px] items-center justify-center rounded-lg border border-dashed border-border/70 text-xs text-muted-foreground">
            Findings will appear here as reviews complete
          </div>
        ) : (
          data.map((item) => {
            const style = SEVERITY_STYLE[item.severity] || SEVERITY_STYLE.unknown;
            return (
              <div key={item.severity} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className={cn('font-medium capitalize', style.label)}>{item.severity}</span>
                  <span className="tabular-nums text-muted-foreground">{item.count}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted/70">
                  <div
                    className={cn('h-full rounded-full transition-all duration-500', style.bar)}
                    style={{ width: `${Math.max((item.count / max) * 100, item.count > 0 ? 4 : 0)}%` }}
                  />
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
