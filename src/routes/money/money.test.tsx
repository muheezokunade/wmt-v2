import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { calculateZakat, naira, parseNaira, type Money } from '../../lib/money';
import { MoneyOverview } from './MoneyOverview';

afterEach(cleanup);

describe('Money', () => {
  it('uses exact kobo and calculates 2.5% at or above the sourced threshold once the lunar year is due', () => {
    expect(parseNaira('18,400.25')).toBe(1_840_025n);
    expect(parseNaira('18,40.25')).toBeNull();
    expect(naira(1_840_025n)).toBe('₦18,400.25');
    const rate = 10_000n; // ₦100 per gram of silver
    expect(calculateZakat(6_123_600n, rate, 'silver', true)).toEqual({
      aboveNisab: true, nisab: 6_123_600n, due: 153_090n,
    });
    expect(calculateZakat(6_123_599n, rate, 'silver', true).due).toBe(0n);
    expect(calculateZakat(6_123_600n, rate, 'silver', false).due).toBe(0n);
  });

  it('shows the selected month, remaining budget and separate totals for income, spending and savings', () => {
    const money: Money = {
      today: '2026-12-03', month: '2026-11-01', months: ['2026-12-01', '2026-11-01'],
      spent: '31550000', income: '65000000', saved: '15000000',
      plan: { budget_kobo: 50000000, income_target_kobo: null, savings_target_kobo: null, note: '' },
      budget_items: [], recent: [], goals: [],
    };
    render(<MemoryRouter><MoneyOverview money={money} base="/grow/money" onMonth={() => {}} /></MemoryRouter>);
    expect(screen.getByRole('combobox', { name: 'Month' })).toHaveProperty('value', '2026-11-01');
    expect(screen.getByText('₦184,500')).toBeTruthy();
    expect(screen.getByText('₦150,000')).toBeTruthy();
  });

  it('B-03: an overspent month shows a minus, a warning colour and the word, with or without a budget', () => {
    const base: Money = {
      today: '2026-12-03', month: '2026-11-01', months: ['2026-11-01'],
      spent: '62500000', income: '65000000', saved: '0',
      plan: { budget_kobo: 50000000, income_target_kobo: null, savings_target_kobo: null, note: '' },
      budget_items: [], recent: [], goals: [],
    };
    const show = (money: Money) => render(<MemoryRouter><MoneyOverview money={money} base="/grow/money" onMonth={() => {}} /></MemoryRouter>);
    show(base);
    expect(screen.getByText('−₦125,000').className).toMatch(/overspent/);
    expect(screen.getByText('November 2026 · overspent')).toBeTruthy();
    expect(screen.getByText('125% of budget used')).toBeTruthy();
    cleanup();
    show({ ...base, plan: null, income: '50000000' });
    expect(screen.getByText('−₦125,000').className).toMatch(/overspent/);
    expect(screen.getByText('More went out than came in')).toBeTruthy();
    cleanup();
    show({ ...base, spent: '50000000' });
    for (const zero of screen.getAllByText('₦0')) expect(zero.className).not.toMatch(/overspent/);
    expect(screen.getByText('November 2026 · left to spend')).toBeTruthy();
  });
});
