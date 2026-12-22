import { notLoaded } from '../../lib/loaded';
import { LoadError } from '../../components/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMoney, writeMoney, type MoneyWrite } from '../../lib/money';
import { MoneyOverview } from './MoneyOverview';
import { MoneyGoals } from './MoneyGoals';
import { MoneyPlan } from './MoneyPlan';
import { ZakatCheck } from './ZakatCheck';
import { DonationSection } from '../donations/DonationSection';
import { Transaction } from './Transaction';
import s from './Money.module.css';

export function MoneyWorkspace({ overview = false }: { overview?: boolean }) {
  const [parameters, setParameters] = useSearchParams();
  const maybeMonth = parameters.get('month');
  const month = maybeMonth && /^\d{4}-(0[1-9]|1[0-2])-01$/.test(maybeMonth) ? maybeMonth : null;
  const query = useMoney(month);
  const client = useQueryClient();
  const navigate = useNavigate();
  const { screen, entry } = useParams();
  const base = '/grow/money';
  const money = query.data;
  const back = base + (money ? '?month=' + money.month : '');
  const save: MoneyWrite = async (action, args) => {
    await writeMoney(action, { p_space: query.space, ...args });
    await client.invalidateQueries({ queryKey: query.queryKey });
  };

  if (notLoaded(query)) return <div className={s.body}><LoadError what="your money" reads={[query]} /></div>;
  if (query.isPending) return <p className={s.body} role="status">Loading Money…</p>;
  if (!money) return <p className={s.body}>Money isn’t open yet.</p>;
  if (overview) return <MoneyOverview money={money} base={base} onMonth={(value) => setParameters({ month: value })} donations={<DonationSection />} />;
  // N-60: one monthly plan. Budget was a screen of its own, so its links still open here.
  if (screen === 'plan' || screen === 'budget') return <MoneyPlan key={money.month} money={money} back={back} save={save} />;
  if (screen === 'goals') return <MoneyGoals money={money} back={back} save={save} />;
  if (screen === 'zakat') return <ZakatCheck today={money.today} back={back} />;
  if (screen === 'new' || screen === 'entry') {
    const transaction = money.recent.find((item) => item.id === entry);
    if (screen === 'entry' && !transaction) return <p className={s.body} role="alert">This transaction couldn’t be found.</p>;
    return <Transaction key={entry} entry={transaction} today={money.today} back={back} save={save}
      onDone={(date) => navigate(base + '?month=' + date.slice(0, 7) + '-01', { replace: true })} />;
  }
  return <p className={s.body}>This Money screen couldn’t be found.</p>;
}

export function Component() {
  return <MoneyWorkspace />;
}
