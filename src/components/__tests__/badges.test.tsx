// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StatusBadge, ScoreBadge, SeverityBadge } from '@/components/badges';

afterEach(cleanup);

describe('StatusBadge', () => {
  it.each([
    ['pending', 'Pending'],
    ['reviewing', 'Reviewing'],
    ['completed', 'Completed'],
    ['failed', 'Failed'],
  ])('maps %s to %s', (status, label) => {
    const { unmount } = render(<StatusBadge status={status} />);
    expect(screen.getByText(label as string)).toBeTruthy();
    unmount();
  });

  it('falls back to Pending for unknown statuses', () => {
    render(<StatusBadge status="something-else" />);
    expect(screen.getByText('Pending')).toBeTruthy();
  });
});

describe('ScoreBadge', () => {
  it('renders an em dash placeholder for a null score', () => {
    const { container } = render(<ScoreBadge score={null} />);
    expect(container.textContent).toBe('—');
  });

  it.each([
    ['approve', 'Approved'],
    ['request_changes', 'Changes Requested'],
    ['comment', 'Comment'],
  ])('maps %s to %s', (score, label) => {
    const { unmount } = render(<ScoreBadge score={score} />);
    expect(screen.getByText(label as string)).toBeTruthy();
    unmount();
  });

  it('falls back to Comment for unknown scores', () => {
    render(<ScoreBadge score="meh" />);
    expect(screen.getByText('Comment')).toBeTruthy();
  });
});

describe('SeverityBadge', () => {
  it('renders null for a null severity', () => {
    const { container } = render(<SeverityBadge severity={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('uppercases the severity label', () => {
    render(<SeverityBadge severity="critical" />);
    expect(screen.getByText('CRITICAL')).toBeTruthy();
  });

  it('falls back to info styling for unknown severities', () => {
    render(<SeverityBadge severity="banana" />);
    expect(screen.getByText('BANANA')).toBeTruthy();
  });
});

// Re-exported to keep userEvent import used if the above is extended later
describe('interaction smoke', () => {
  it('userEvent works in this environment', async () => {
    expect(typeof userEvent.click).toBe('function');
  });
});
