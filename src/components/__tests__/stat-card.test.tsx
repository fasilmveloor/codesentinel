// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StatCard } from '@/components/stat-card';

// framer-motion's WAAPI animations throw unhandled cancels under happy-dom;
// the fade-in wrapper is irrelevant for these tests.
vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: { children?: React.ReactNode }) => (
      <div {...props}>{children}</div>
    ),
  },
}));

afterEach(cleanup);

describe('StatCard', () => {
  it('renders title, value and description', () => {
    render(
      <StatCard title="Total Reviews" value={42} description="all time" icon={<span>i</span>} />
    );
    expect(screen.getByText('Total Reviews')).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();
    expect(screen.getByText('all time')).toBeTruthy();
  });

  it('renders without a click handler as a plain card', () => {
    const { container } = render(
      <StatCard title="Total" value={1} icon={<span>i</span>} />
    );
    expect(container.querySelector('[role="button"]')).toBeNull();
  });

  it('exposes a clickable filter card with aria-pressed state', async () => {
    const onClick = vi.fn();
    render(
      <StatCard
        title="Approved"
        value={7}
        icon={<span>i</span>}
        onClick={onClick}
        active={false}
        filterLabel="Filter by approve verdict"
      />
    );

    const card = screen.getByRole('button');
    expect(card.getAttribute('aria-pressed')).toBe('false');
    expect(card.getAttribute('aria-label')).toContain('Filter by approve verdict');

    await userEvent.click(card);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('reflects the active filter state', () => {
    render(
      <StatCard title="Active" value={2} icon={<span>i</span>} onClick={() => {}} active />
    );
    const card = screen.getByRole('button');
    expect(card.getAttribute('aria-pressed')).toBe('true');
  });

  it('responds to Enter and Space keys', async () => {
    const onClick = vi.fn();
    render(<StatCard title="Total" value={3} icon={<span>i</span>} onClick={onClick} />);

    const card = screen.getByRole('button');
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onClick).toHaveBeenCalledTimes(1);

    card.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(onClick).toHaveBeenCalledTimes(2);
  });
});
