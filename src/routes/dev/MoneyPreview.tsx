import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BottomNav, TabHeader, Tabs } from '../../components/ui';
import { type Money, type MoneyWrite } from '../../lib/money';
import { MoneyOverview } from '../money/MoneyOverview';
import { MoneyGoals } from '../money/MoneyGoals';
import { MoneyPlan } from '../money/MoneyPlan';
import { ZakatCheck } from '../money/ZakatCheck';
import { Transaction } from '../money/Transaction';

const base = '/dev/money';
const sample: Money = {
  today: '2026-12-03', month: '2026-11-01', months: ['2026-12-01', '2026-11-01', '2026-10-01', '2026-09-01'],
  income: '65000000', spent: '31550000', saved: '15000000',
  plan: { budget_kobo: 50000000, income_target_kobo: 64000000, savings_target_kobo: 15000000, note: '' },
  budget_items: [{ category: 'Food', amount_kobo: 9000000, spent_kobo: '5510000' }],
  recent: [
    { id: 'salary', kind: 'income', amount_kobo: 65000000, category: 'Salary', note: '', entry_on: '2026-11-28' },
    { id: 'rent', kind: 'saved', amount_kobo: 15000000, category: 'Rent', note: 'Rent savings', entry_on: '2026-11-28' },
    { id: 'food', kind: 'spent', amount_kobo: 1840000, category: 'Food', note: 'Food and groceries', entry_on: '2026-11-27' },
  ],
  goals: [{ id: 'fund', kind: 'saving', title: 'Emergency fund', target_kobo: 20000000, progress_kobo: 10000000, due_on: null, note: '' }],
};

export function Component() {
  const { screen, entry } = useParams();
  const navigate = useNavigate();
  const [section, setSection] = useState('money');
  // MONEY-PER-DAY: ?now opens on the current month, part spent, 10 days from its end.
  const now = new URLSearchParams(window.location.search).has('now');
  const [month, setMonth] = useState(now ? '2026-12-01' : sample.month);
  const money = now && month === '2026-12-01' ? { ...sample, today: '2026-12-22', month } : month === sample.month ? sample : month === '2026-10-01' ? { ...sample, month, spent: new URLSearchParams(window.location.search).get('spent') ?? '62500000' } /* B-03: overspent */ : month === '2026-09-01' ? { ...sample, month, income: '2500000000', spent: '1250000000', plan: null, budget_items: [] } /* M-18: large amounts */ : { ...sample, month, recent: [], income: '0', spent: '0', saved: '0', plan: null, budget_items: [] };
  const save: MoneyWrite = async () => {};
  return <div style={{ maxWidth: 850, margin: '0 auto' }}>
    {screen === 'new' || screen === 'entry' ? <Transaction entry={money.recent.find((item) => item.id === entry)} today={money.today}
      back={base} save={save} onDone={() => navigate(base)} />
      : screen === 'zakat' ? <ZakatCheck today={money.today} back={base} />
      : screen === 'plan' || screen === 'budget' ? <MoneyPlan money={money} back={base} save={save} />
      : screen === 'goals' ? <MoneyGoals money={money} back={base} save={save} />
      : <>
        <TabHeader title="Grow" subline="Qur'an, learning and money" unread={0} />
        <Tabs label="Grow sections" tabs={[{ id: 'quran', label: "Qur'an" }, { id: 'learn', label: 'Learn' }, { id: 'money', label: 'Money' }]}
          value={section} onChange={setSection} />
        {section === 'money' && <MoneyOverview money={money} base={base} onMonth={setMonth} />}
      </>}
    <BottomNav />
  </div>;
}
