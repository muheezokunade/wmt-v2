import { useState } from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculateZakat, groupNaira, koboInput, naira, parseNaira, type Money } from '../../lib/money';
import { MoneyGoals } from './MoneyGoals';
import { MoneyOverview } from './MoneyOverview';
import { MoneyPlan } from './MoneyPlan';
import { Transaction } from './Transaction';
import { ZakatCheck } from './ZakatCheck';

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
    expect(screen.getByText('Overspent')).toBeTruthy();
    expect(screen.getAllByText('125% of budget used')).toHaveLength(2); // the hero's line and the plan's
    cleanup();
    show({ ...base, plan: null, income: '50000000' });
    expect(screen.getByText('−₦125,000').className).toMatch(/overspent/);
    expect(screen.getByText('More went out than came in')).toBeTruthy();
    cleanup();
    show({ ...base, spent: '50000000' });
    for (const zero of screen.getAllByText('₦0')) expect(zero.className).not.toMatch(/overspent/);
    expect(screen.getByText('Left to spend')).toBeTruthy();
  });
});

describe('MONEY-PER-DAY', () => {
  const at = (today: string, spent: string, over: Partial<Money> = {}): Money => ({
    today, month: today.slice(0, 7) + '-01', months: ['2026-12-01', '2026-11-01'], spent, income: '65000000', saved: '0',
    plan: { budget_kobo: 50000000, income_target_kobo: null, savings_target_kobo: null, note: '' }, budget_items: [], recent: [], goals: [], ...over,
  });
  const line = (money: Money) => {
    cleanup();
    render(<MemoryRouter><MoneyOverview money={money} base="/grow/money" onMonth={() => {}} /></MemoryRouter>);
    return document.body.textContent ?? '';
  };

  it('says what is left a day, today included, rounded down to the naira', () => {
    expect(line(at('2026-12-22', '31550000'))).toContain('63% of ₦500,000 used · ₦18,450 a day for 10 days');
    expect(line(at('2026-12-01', '0', { recent: [] }))).toContain('0% of ₦500,000 used · ₦16,129 a day for 31 days');
    expect(line(at('2026-12-31', '49950050'))).toContain('₦499 a day for 1 day');
    expect(line(at('2027-02-27', '40000000'))).toContain('₦50,000 a day for 2 days');
    expect(line(at('2028-02-27', '41000000'))).toContain('₦30,000 a day for 3 days'); // a leap year
  });

  it('gives no daily figure for another month, with no budget, or with nothing left', () => {
    for (const money of [
      at('2026-12-03', '31550000', { month: '2026-11-01' }), at('2026-12-03', '31550000', { plan: null }),
      at('2026-12-03', '50000000'), at('2026-12-03', '49999950'), at('2026-12-03', '62500000'),
    ]) expect(line(money)).not.toContain(' a day');
    expect(line(at('2026-12-03', '31550000', { month: '2026-11-01' }))).toContain('63% of budget used');
  });

  it('category limits count as the budget too', () => {
    expect(line(at('2026-12-31', '1000000', { plan: null, budget_items: [{ category: 'Food', amount_kobo: 2000000, spent_kobo: '1000000' }] }))).toContain('₦10,000 a day for 1 day');
  });

  it('over budget, a button opens the limit of the month on screen; never without a budget', () => {
    line(at('2026-12-03', '62500000', { month: '2026-11-01' }));
    expect(screen.getByRole('link', { name: 'Change November’s budget' }).getAttribute('href')).toBe('/grow/money/plan?month=2026-11-01');
    for (const money of [at('2026-12-03', '70000000', { plan: null }), at('2026-12-03', '50000000'), at('2026-12-03', '100')]) {
      line(money);
      expect(screen.queryByRole('link', { name: /budget$/ })).toBeNull();
    }
  });
});

describe('UX-GROW: Money', () => {
  const money: Money = {
    today: '2026-12-03', month: '2026-11-01', months: ['2026-12-01', '2026-11-01', '2026-10-01'],
    spent: '31550000', income: '65000000', saved: '15000000',
    plan: { budget_kobo: 50000000, income_target_kobo: null, savings_target_kobo: 15000000, note: 'Cook at home' },
    budget_items: [{ category: 'Food', amount_kobo: 9000000, spent_kobo: '5510000' }, { category: 'Data', amount_kobo: 0, spent_kobo: '0' }],
    recent: [{ id: 'a', kind: 'spent', amount_kobo: 100, category: 'Food', note: '', entry_on: '2026-11-02' }],
    goals: [{ id: 'fund', kind: 'saving', title: 'Emergency fund', target_kobo: 20000000, progress_kobo: 10000000, due_on: null, note: '' }],
  };
  const show = (screenToShow: React.ReactNode) => render(<MemoryRouter>{screenToShow}</MemoryRouter>);

  it('M-42: a saved amount comes back as it reads, and one being typed gets its commas', () => {
    expect([koboInput(50000000), koboInput(1840025), koboInput(0), koboInput(null)]).toEqual(['500,000', '18,400.25', '0', '']);
    expect(['1250000', '12,50000', '5000.5', '₦ 5000', '0050', '.', 'abc', ''].map(groupNaira)).toEqual(['1,250,000', '1,250,000', '5,000.5', '5,000', '50', '.', 'abc', '']);
    // What the field shows is always something that can be saved.
    for (const kobo of [0n, 5n, 100n, 123456789n, 999_999_999_999_999n]) expect(parseNaira(koboInput(kobo))).toBe(kobo);
  });

  it('M-42: Add a transaction marks the thousands and saves the amount typed', async () => {
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValue(undefined);
    show(<Transaction today="2026-12-03" back="/grow/money" save={save} onDone={() => {}} />);
    const amount = screen.getByLabelText('Amount in naira') as HTMLInputElement;
    expect(amount.placeholder).toBe('0');
    await user.type(amount, '1250000');
    expect(amount.value).toBe('1,250,000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(save.mock.calls[0]![1]).toMatchObject({ p_amount_kobo: '125000000' });
  });

  it('N-60: one plan saves the limit, income and savings, and nothing when one of them is wrong', async () => {
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValue(undefined);
    show(<MoneyPlan money={money} back="/grow/money" save={save} />);
    expect(screen.getByRole('heading', { name: 'Monthly plan' })).toBeTruthy();
    expect(screen.getByText('₦315,500 of ₦500,000')).toBeTruthy();
    const limit = screen.getByLabelText('Spending limit') as HTMLInputElement;
    expect(limit.value).toBe('500,000');
    await user.type(screen.getByLabelText('Expected income'), 'lots');
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    expect(screen.getByRole('alert').textContent).toBe('Expected income: enter an amount in naira, like 5,000.');
    // Three amounts, so the wrong one is marked and has the cursor.
    const wrong = screen.getByLabelText('Expected income');
    expect(wrong.getAttribute('aria-invalid')).toBe('true');
    expect(limit.getAttribute('aria-invalid')).toBeNull();
    expect(document.activeElement).toBe(wrong);
    expect(save).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText('Expected income'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(wrong.getAttribute('aria-invalid')).toBeNull();
    await user.type(screen.getByLabelText('Expected income'), '640000');
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    expect(save.mock.calls.map((call) => call[1])).toEqual([
      expect.objectContaining({ p_section: 'budget', p_budget: '50000000' }),
      expect.objectContaining({ p_section: 'plan', p_income: '64000000', p_savings: '15000000', p_note: 'Cook at home' }),
    ]);
  });

  it('N-60: categories are the ones a transaction offers, and one set to 0 is gone', async () => {
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValue(undefined);
    show(<MoneyPlan money={money} back="/grow/money" save={save} />);
    expect(screen.getByRole('progressbar', { name: 'Food spending' }).getAttribute('aria-valuenow')).toBe('61');
    expect(screen.queryByRole('progressbar', { name: 'Data spending' })).toBeNull();
    await user.click(screen.getByText('Add a category limit'));
    const group = screen.getByRole('group', { name: 'Category' });
    expect(within(group).getAllByRole('radio').map((radio) => (radio as HTMLInputElement).value)).toEqual(['Transport', 'Family', 'Bills', 'Data', 'Charity', 'Other']);
    await user.click(within(group).getByRole('radio', { name: 'Bills' }));
    await user.type(screen.getByLabelText('Limit for the month'), '20000');
    await user.click(screen.getAllByRole('button', { name: 'Save limit' }).at(-1)!);
    expect(save).toHaveBeenCalledWith('set_money_budget_item', { p_month: '2026-11-01', p_category: 'Bills', p_amount: '2000000' });
  });

  it('a month whose last category limit was removed has no budget, so it is not overspent', () => {
    show(<MoneyOverview money={{ ...money, spent: '3000000', plan: null, budget_items: [{ category: 'Food', amount_kobo: 0, spent_kobo: '3000000' }] }} base="/grow/money" onMonth={() => {}} />);
    expect(screen.queryByText('Overspent')).toBeNull();
    expect(screen.queryByText('Monthly budget is ₦0')).toBeNull();
    expect(screen.getByText('After spending and saving')).toBeTruthy();
  });

  it('a digit typed into the middle of an amount is saved, not refused', async () => {
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValue(undefined);
    show(<MoneyPlan money={money} back="/grow/money" save={save} />);
    const limit = screen.getByLabelText('Spending limit') as HTMLInputElement;
    await user.type(limit, '1{Enter}', { initialSelectionStart: 1, initialSelectionEnd: 1 });
    expect(save.mock.calls[0]![1]).toMatchObject({ p_budget: '510000000' });
  });

  it('saving, adding and removing a category limit each say so once the new amounts are in', async () => {
    const user = userEvent.setup();
    function Live() {
      const [now, setNow] = useState(money);
      return <MoneyPlan money={now} back="/grow/money" save={async (_name, body) => {
        const { p_category: category, p_amount: amount } = body as { p_category: string; p_amount: string };
        setNow((old) => ({ ...old, budget_items: [...old.budget_items.filter((item) => item.category !== category), { category, amount_kobo: Number(amount), spent_kobo: '0' }] }));
      }} />;
    }
    show(<Live />);
    const food = screen.getByLabelText('Limit for Food');
    await user.clear(food);
    await user.type(food, '95000');
    await user.click(within(food.closest('form')!).getByRole('button', { name: 'Save limit' }));
    expect(await screen.findByText('Food limit saved.')).toBeTruthy();
    expect(screen.getByLabelText('Limit for Food')).toBe(food); // the same field, still there
    await user.click(screen.getByText('Add a category limit'));
    await user.type(screen.getByLabelText('Limit for the month'), '20000{Enter}');
    expect(await screen.findByText('Transport limit saved.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Transport limit saved.'));
    await user.clear(food);
    await user.type(food, '0{Enter}');
    expect(await screen.findByText('Food limit removed.')).toBeTruthy();
    expect(screen.queryByLabelText('Limit for Food')).toBeNull();
  });

  it('N-60: an empty month says what the plan is for', () => {
    show(<MoneyPlan money={{ ...money, plan: null, budget_items: [] }} back="/grow/money" save={vi.fn()} />);
    expect(screen.getByText('Set a limit for the month and we’ll show how you’re doing.')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('N-62, P-29: Savings goals show how far each one is', () => {
    show(<MoneyGoals money={money} back="/grow/money" save={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Savings goals' })).toBeTruthy();
    expect(screen.getByText('₦100,000 of ₦200,000 · 50%')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Emergency fund progress' }).getAttribute('aria-valuenow')).toBe('50');
  });

  it('N-65: the plan and goals say where they are, and the month steps from one to the next', async () => {
    const user = userEvent.setup();
    const onMonth = vi.fn();
    show(<MoneyOverview money={money} base="/grow/money" onMonth={onMonth} />);
    const tools = within(screen.getByRole('navigation', { name: 'Money tools' }));
    expect(tools.getAllByRole('link').map((link) => link.textContent)).toEqual(['Monthly plan63% of budget used', 'Savings goals1 goal']);
    await user.click(screen.getByRole('button', { name: 'Earlier month' }));
    await user.click(screen.getByRole('button', { name: 'Later month' }));
    expect(onMonth.mock.calls).toEqual([['2026-10-01'], ['2026-12-01']]);
  });

  it('N-61: asks two questions and a price, and says what the answer means', async () => {
    const user = userEvent.setup();
    show(<ZakatCheck today="2026-12-03" back="/grow/money" />);
    await user.type(screen.getByLabelText('How much have you saved?'), '100000');
    await user.type(screen.getByLabelText('Today’s price for 1 gram of silver'), '100');
    const check = () => user.click(screen.getByRole('button', { name: 'Check zakat' }));
    await check();
    expect(screen.getByRole('heading', { name: 'Check your date' })).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'Yes' }));
    await check();
    expect(screen.getByRole('heading', { name: 'Estimated zakat on these savings: ₦2,500' })).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'No' }));
    await check();
    expect(screen.getByRole('heading', { name: 'Not due yet' })).toBeTruthy();
    await user.clear(screen.getByLabelText('How much have you saved?'));
    await user.type(screen.getByLabelText('How much have you saved?'), '1000');
    await check();
    expect(screen.getByRole('heading', { name: 'These savings on their own are below nisab' })).toBeTruthy();
    expect(screen.getByText(/Gold, silver or business stock can change that\./)).toBeTruthy();
  });
});
