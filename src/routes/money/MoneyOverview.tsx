import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ButtonLink, Hero, Row, skyEnd } from '../../components/ui';
import { BackIcon, ChevronIcon } from '../../components/ui/icons';
import { categoryLimits, labelMoneyDate, labelMoneyMonth, monthOwner, naira, perDay, type Money } from '../../lib/money';
import { Amount } from './Naira';
import s from './Money.module.css';

export function MoneyOverview({ money, base, onMonth, donations }: { money: Money; base: string; onMonth: (month: string) => void; donations?: ReactNode }) {
  const spent = BigInt(money.spent);
  const budget = money.plan?.budget_kobo ?? categoryLimits(money).total;
  const left = budget === null ? BigInt(money.income) - spent - BigInt(money.saved) : BigInt(budget) - spent;
  const overspent = left < 0n;
  const used = budget && BigInt(budget) > 0n ? Number((spent * 100n + BigInt(budget) / 2n) / BigInt(budget)) : undefined;
  const daily = budget === null ? null : perDay(money, left);
  const nothingYet = !used && left === 0n && !money.recent.length;
  // Newest first, so the earlier month is the next one along.
  const at = money.months.indexOf(money.month);
  const step = (label: string, month: string | undefined, icon: ReactNode) => (
    <button type="button" className={s.monthStep} aria-label={label} disabled={!month} onClick={() => month && onMonth(month)}>{icon}</button>
  );
  const long = naira(left).length;
  const link = (part: string) => base + '/' + part + '?month=' + money.month;
  return (
    <div className={s.body}>
      <div data-sky-end="" ref={skyEnd} className={s.hero}>
        <Hero tint="money" label={overspent ? 'Overspent' : 'Left to spend'}
          headingDecoration={<div className={s.month}>
            {step('Earlier month', money.months[at + 1], <BackIcon />)}
            <select aria-label="Month" value={money.month} onChange={(event) => onMonth(event.target.value)}>
              {money.months.map((month) => <option key={month} value={month}>{labelMoneyMonth(month)}</option>)}
            </select>
            {step('Later month', money.months[at - 1], <ChevronIcon size={20} />)}
          </div>}
          value={<Amount kobo={left} className={[long > 11 ? s.longest : long > 9 && s.long, overspent && s.overspent].filter(Boolean).join(' ')} />} progress={used} tone={used === undefined || used < 80 ? 'good' : overspent ? 'over' : 'near'} progressLabel="Spending budget used"
          line={used === undefined ? (budget === null ? (overspent ? 'More went out than came in' : nothingYet ? 'Add what came in to see what’s left' : 'After spending and saving') : 'Monthly budget is ₦0') : daily ? <>{used}% of {naira(budget!)} used · <strong className={s.perDay}>{naira(daily.kobo)} a day</strong> for {daily.days} {daily.days === 1 ? 'day' : 'days'}</> : used + '% of budget used'}>
          <div className={s.summary}>
            <div><strong className={s.income}><Amount kobo={money.income} columns={3} /></strong>came in</div>
            <div><strong><Amount kobo={money.spent} columns={3} /></strong>spent</div>
            <div><strong><Amount kobo={money.saved} columns={3} /></strong>saved</div>
          </div>
          <ButtonLink to={link('new')} block>Add a transaction</ButtonLink>
          {/* MONEY-PER-DAY: over budget, there's a way to put it right: the limit of the month on screen. */}
          {overspent && budget !== null && <ButtonLink to={link('plan')} variant="secondary" block className={s.fixBudget}>Change {monthOwner(money.month)} budget</ButtonLink>}
        </Hero>
      </div>

      <nav className={s.tiles} aria-label="Money tools">
        {([['Monthly plan', 'plan', used !== undefined ? used + '% of budget used' : money.plan?.savings_target_kobo ? naira(money.saved) + ' saved' : 'Set a limit for the month'],
          ['Savings goals', 'goals', money.goals.length ? money.goals.length + (money.goals.length === 1 ? ' goal' : ' goals') : 'Start one']] as const).map(([name, to, line]) => (
          <Link key={to} to={link(to)} className={s.tile}><strong>{name}</strong><span>{line}</span></Link>
        ))}
      </nav>

      {donations}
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
      <div className={s.lookGroup}>
        <Row title="Zakat check" subline="See whether zakat is due on your savings" to={link('zakat')} />
      </div>
    </div>
  );
}
