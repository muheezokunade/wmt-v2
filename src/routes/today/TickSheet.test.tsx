import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TickSheet } from './TickSheet';

describe('TickSheet, a prayer from the prayers’ start date (Reviewer, #830 27 Dec 20:17)', () => {
  it('asks "Untick this prayer?" with the Reviewer’s words and buttons', () => {
    render(<TickSheet mode="untick" title="Asr" apartPrayer="compulsory" onYes={vi.fn()} onNo={vi.fn()} />);
    const sheet = screen.getByRole('dialog', { name: 'Untick this prayer?' });
    expect(sheet.textContent).toContain('This will untick Asr. If it stays unticked, the day is missed.');
    expect(screen.getByRole('button', { name: 'Keep it ticked' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yes, untick it' })).toBeTruthy();
  });
  it('on her first prayers day it doesn’t say the day is missed', () => {
    render(<TickSheet mode="untick" title="Asr" apartPrayer="open" onYes={vi.fn()} onNo={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Untick this prayer?' }).textContent).not.toContain('missed');
  });
  it('anything else keeps "Uncheck this task?"', () => {
    render(<TickSheet mode="untick" title="Read" onYes={vi.fn()} onNo={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Uncheck this task?' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Keep it checked' })).toBeTruthy();
  });
});
