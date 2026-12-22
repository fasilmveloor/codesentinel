// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const setTheme = vi.fn();
const { useThemeMock } = vi.hoisted(() => ({
  useThemeMock: vi.fn(),
}));

vi.mock('next-themes', () => ({
  useTheme: () => useThemeMock(),
  ThemeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { ThemeToggle } from '@/components/layout/theme-toggle';

afterEach(cleanup);

beforeEach(() => {
  setTheme.mockClear();
  useThemeMock.mockReset();
});

describe('ThemeToggle', () => {
  it('offers switching to light when the current theme is dark', async () => {
    useThemeMock.mockReturnValue({ resolvedTheme: 'dark', setTheme });
    render(<ThemeToggle />);

    const button = screen.getByRole('button');
    expect(button.getAttribute('aria-label')).toBe('Switch to light theme');

    await userEvent.click(button);
    expect(setTheme).toHaveBeenCalledWith('light');
  });

  it('offers switching to dark when the current theme is light', async () => {
    useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme });
    render(<ThemeToggle />);

    const button = screen.getByRole('button');
    expect(button.getAttribute('aria-label')).toBe('Switch to dark theme');

    await userEvent.click(button);
    expect(setTheme).toHaveBeenCalledWith('dark');
  });

  it('treats an unknown resolved theme as dark', async () => {
    useThemeMock.mockReturnValue({ resolvedTheme: undefined, setTheme });
    render(<ThemeToggle />);
    const button = screen.getByRole('button');
    expect(button.getAttribute('aria-label')).toBe('Switch to light theme');
  });
});
