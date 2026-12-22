import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ButtonLink, FieldHelp, Hero, Row, skyEnd } from '../../components/ui';
import { labelMoneyDate, labelMoneyMonth, naira, type Money } from '../../lib/money';
import s from './Money.module.css';

export function MoneyOverview({ money, base, onMonth, donations }: { money: Money; base: string; onMonth: (month: string) => void; donations?: ReactNode }) {
  const spent = BigInt(money.spent);
  const budget = money.plan?.budget_kobo ?? (money.budget_items.length
    ? money.budget_items.reduce((sum, item) => sum + BigInt(item.amount_kobo), 0n) : null);
  const left = budget === null ? BigInt(money.income) - spent - BigInt(money.saved) : BigInt(budget) - spent;
  const overspent = left < 0n;
  const used = budget && BigInt(budget) > 0n ? Number((spent * 100n + BigInt(budget) / 2n) / BigInt(budget)) : undefined;
  const monthName = labelMoneyMonth(money.month);
  const figure = naira(left);
  const small = (kobo: string) => (naira(kobo).length > 10 ? s.smaller : '');
  const link = (part: string) => base + '/' + part + '?month=' + money.month;
  return (
    <div className={s.body}>
      <div data-sky-end="" ref={skyEnd} className={s.hero}>
        <Hero tint="money" label={monthName + (overspent ? ' · overspent' : ' · left to spend')}
          value={<span className={[s.figure, figure.length > 11 ? s.longest : figure.length > 9 && s.long, overspent && s.overspent].filter(Boolean).join(' ')}
            style={{ '--chars': figure.length } as CSSProperties}>{figure}</span>} progress={used} progressLabel="Spending budget used"
          line={used === undefined ? (budget === null ? (overspent ? 'More went out than came in' : 'After spending and saving') : 'Monthly budget is ₦0') : used + '% of budget used'}>
          <div className={s.summary}>
            <div><strong className={`${s.income} ${small(money.income)}`}>{naira(money.income)}</strong>came in</div>
            <div><strong className={small(money.spent)}>{naira(money.spent)}</strong>spent</div>
            <div><strong className={small(money.saved)}>{naira(money.saved)}</strong>saved</div>
          </div>
          <ButtonLink to={link('new')} block>Add a transaction</ButtonLink>
        </Hero>
      </div>

      <div className={s.field}>
        <FieldHelp label={<label htmlFor="money-month">Month</label>} help="Money opens on the latest month with transactions. Pick another month to see its figures." />
        <select id="money-month" value={money.month} onChange={(event) => onMonth(event.target.value)}>
          {money.months.map((month) => <option key={month} value={month}>{labelMoneyMonth(month)}</option>)}
        </select>
      </div>

      {donations}
      <div className={s.lookGroup}>
        <Row title="Zakat check" subline="Estimate zakat on your savings" to={link('zakat')} />
      </div>
      <div className={s.choices} aria-label="Money tools">
        <ButtonLink to={link('budget')} variant="soft">Budget</ButtonLink>
        <ButtonLink to={link('plan')} variant="soft">Plan</ButtonLink>
        <ButtonLink to={link('goals')} variant="soft">Goals</ButtonLink>
      </div>

      <section className={s.lookPanel}>
        <h2>Recent</h2>
        {money.recent.length ? money.recent.map((entry) => (
          <Row key={entry.id} title={entry.note || entry.category}
            subline={labelMoneyDate(entry.entry_on) + ' · ' + entry.category}
            value={<span className={entry.kind === 'income' ? s.income : undefined}>
              {entry.kind === 'income' ? '+' : '−'}{naira(entry.amount_kobo)}
            </span>}
            to={link('entry/' + entry.id)} />
        )) : <p className={s.muted}>No transactions this month. <Link to={link('new')}>Add your first transaction</Link>.</p>}
      </section>
    </div>
  );
}
