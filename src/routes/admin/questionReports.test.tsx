// QUESTION-REPORT (c840, 1): reports about questions no longer in the app show as one row with Clear, so the count never sticks.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ReportList } from './QuestionReports';

afterEach(cleanup);
const props = { list: [], withdrawn: [], busy: null, onLooked: vi.fn(), onWithdraw: vi.fn(), onBringBack: vi.fn() };

it('"2 reports about questions no longer in the app", and Clear clears them', async () => {
  const onClearGone = vi.fn();
  render(<MemoryRouter><ReportList {...props} gone={{ keys: ['0123456789abcdef', 'fedcba9876543210'], reports: 2 }} onClearGone={onClearGone} /></MemoryRouter>);
  expect(screen.getByText('2 reports about questions no longer in the app')).toBeTruthy();
  expect(screen.queryByText(/Nothing to look at/)).toBeNull();
  await userEvent.setup().click(screen.getByRole('button', { name: 'Clear' }));
  expect(onClearGone).toHaveBeenCalledWith({ keys: ['0123456789abcdef', 'fedcba9876543210'], reports: 2 });
});

it('one report about one removed question: singular', () => {
  render(<MemoryRouter><ReportList {...props} gone={{ keys: ['0123456789abcdef'], reports: 1 }} /></MemoryRouter>);
  expect(screen.getByText('1 report about a question no longer in the app')).toBeTruthy();
});

it('nothing at all: "Nothing to look at"', () => {
  render(<MemoryRouter><ReportList {...props} /></MemoryRouter>);
  expect(screen.getByText(/Nothing to look at/)).toBeTruthy();
});
