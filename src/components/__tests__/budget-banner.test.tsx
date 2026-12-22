// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { BudgetBanner } from '@/components/dashboard/budget-banner';
import type { TokenBudgetStatus } from '@/lib/budget';

function makeStatus(overrides: Partial<TokenBudgetStatus> = {}): TokenBudgetStatus {
  return {
    enabled: true,
    budgetTokens: 100_000,
    usedTokens: 10_000,
    percent: 10,
    level: 'ok',
    costPerMillion: null,
    estimatedCostUsd: null,
    monthStart: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

afterEach(cleanup);

describe('BudgetBanner', () => {
  it('renders nothing when there is no budget data', () => {
    const { container } = render(<BudgetBanner budget={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('renders nothing when the budget is disabled', () => {
    const { container } = render(
      <BudgetBanner budget={makeStatus({ enabled: false, level: 'disabled', percent: null })} />
    );
    expect(container.innerHTML).toBe('');
  });

  it('renders nothing while usage is within limits', () => {
    const { container } = render(<BudgetBanner budget={makeStatus({ level: 'ok' })} />);
    expect(container.innerHTML).toBe('');
  });

  it('warns at >= 80% of the budget', () => {
    render(
      <BudgetBanner
        budget={makeStatus({
          level: 'warning',
          usedTokens: 85_000,
          percent: 85,
        })}
      />
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Approaching monthly token budget')).toBeTruthy();
    expect(screen.getByText(/85\.0k of 100\.0k tokens/)).toBeTruthy();
  });

  it('alerts once the budget is exceeded', () => {
    render(
      <BudgetBanner
        budget={makeStatus({
          level: 'exceeded',
          usedTokens: 120_000,
          percent: 120,
        })}
      />
    );
    expect(screen.getByText('Monthly token budget exceeded')).toBeTruthy();
    expect(screen.getByText(/120%/)).toBeTruthy();
  });

  it('shows the estimated spend when a cost per million is configured', () => {
    render(
      <BudgetBanner
        budget={makeStatus({
          level: 'exceeded',
          usedTokens: 120_000,
          percent: 120,
          costPerMillion: 3,
          estimatedCostUsd: 0.36,
        })}
      />
    );
    expect(screen.getByText(/~\$0\.36 estimated spend/)).toBeTruthy();
  });

  it('caps the progress bar at 100%', () => {
    render(
      <BudgetBanner
        budget={makeStatus({
          level: 'exceeded',
          usedTokens: 200_000,
          percent: 200,
        })}
      />
    );
    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('200');
    expect((bar as HTMLElement).style.width).toBe('100%');
  });
});
