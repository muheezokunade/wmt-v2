import { useState } from 'react';
import { Row, SubHeader } from '../../components/ui';
import { calculateZakat, ENTRY_TYPES, koboInput, labelMoneyDate, labelMoneyMonth, moneyField, naira, NISAB, optionalKobo, requiredKobo, ZAKAT_SOURCE, type Money, type MoneyGoal, type MoneyWrite } from '../../lib/money';
import { MoneyField, MoneyForm } from './MoneyForm';
import s from './Money.module.css';

export function MoneyBudget({ money, back, save }: { money: Money; back: string; save: MoneyWrite }) {
  return <>
    <SubHeader title="Budget" subline={labelMoneyMonth(money.month)} backTo={back} />
    <div className={s.body}>
      <MoneyForm button="Save spending limit" onSave={(data) => save('save_money_month', {
        p_month: money.month, p_budget: optionalKobo(data, 'budget'), p_section: 'budget', p_income: null, p_savings: null, p_note: null,
      })}>
        <MoneyField label="Monthly spending limit (₦)" help="Set the amount available for expenses this month. Leave blank to use your category budgets.">
          {(id) => <input id={id} name="budget" inputMode="decimal" defaultValue={koboInput(money.plan?.budget_kobo)} />}
        </MoneyField>
      </MoneyForm>

      <section className={s.section}>
        <h2>Category budgets</h2>
        {money.budget_items.map((item) => <Row key={item.category} title={item.category}
          subline={naira(item.spent_kobo) + ' spent'} value={naira(item.amount_kobo)} />)}
        <MoneyForm button="Save category budget" onSave={(data) => save('set_money_budget_item', {
          p_month: money.month, p_category: moneyField(data, 'category'), p_amount: requiredKobo(data, 'amount', true),
        })}>
          <MoneyField label="Category" help="Type one of your spending categories, such as Food or Transport. Use the same name as your transactions.">
            {(id) => <><input id={id} name="category" maxLength={120} list="known-money-categories" required />
              <datalist id="known-money-categories">{[...new Set([...ENTRY_TYPES[0].categories, ...money.budget_items.map((item) => item.category)])]
                .map((item) => <option key={item} value={item} />)}</datalist></>}
          </MoneyField>
          <MoneyField label="Planned amount (₦)" help="Set a limit for this category for the selected month.">
            {(id) => <input id={id} name="amount" inputMode="decimal" required />}
          </MoneyField>
        </MoneyForm>
      </section>
    </div>
  </>;
}

export function MoneyPlan({ money, back, save }: { money: Money; back: string; save: MoneyWrite }) {
  return <>
    <SubHeader title="Plan" subline={labelMoneyMonth(money.month)} backTo={back} />
    <div className={s.body}>
      <div className={s.lookGroup}>
        <Row title="Income so far" value={naira(money.income)} />
        <Row title="Saved so far" value={naira(money.saved)} />
      </div>
      <MoneyForm button="Save monthly plan" onSave={(data) => save('save_money_month', {
        p_month: money.month, p_budget: null, p_section: 'plan', p_income: optionalKobo(data, 'income'),
        p_savings: optionalKobo(data, 'saving'), p_note: moneyField(data, 'note'),
      })}>
        <MoneyField label="Expected income (₦)" help="Estimate the income you expect to come in this month.">
          {(id) => <input id={id} inputMode="decimal" name="income" defaultValue={koboInput(money.plan?.income_target_kobo)} />}
        </MoneyField>
        <MoneyField label="Savings target (₦)" help="How much you want to put aside this month.">
          {(id) => <input id={id} inputMode="decimal" name="saving" defaultValue={koboInput(money.plan?.savings_target_kobo)} />}
        </MoneyField>
        <MoneyField label="Plan note (optional)" help="Write what you want to do differently with your money this month.">
          {(id) => <textarea id={id} name="note" maxLength={2000} defaultValue={money.plan?.note} />}
        </MoneyField>
      </MoneyForm>
    </div>
  </>;
}

const GOAL_TYPES = [
  { id: 'saving', name: 'Saving' }, { id: 'debt', name: 'Paying off a balance' },
  { id: 'amount', name: 'Another amount' }, { id: 'habit', name: 'Habit' },
] as const;

function GoalForm({ goal, save, after }: { goal?: MoneyGoal; save: MoneyWrite; after?: () => void }) {
  const [kind, setKind] = useState<MoneyGoal['kind']>(goal?.kind ?? 'saving');
  const [id, setId] = useState(() => goal?.id ?? crypto.randomUUID());
  return <MoneyForm button="Save goal" onSave={async (data) => {
    await save('save_money_goal', {
      p_id: id, p_kind: kind, p_title: moneyField(data, 'title'),
      p_target: kind === 'habit' ? null : requiredKobo(data, 'target'),
      p_progress: kind === 'habit' ? '0' : optionalKobo(data, 'progress') ?? '0',
      p_due: moneyField(data, 'date') || null, p_note: moneyField(data, 'note'),
    });
    if (!goal) setId(crypto.randomUUID());
    after?.();
  }}>
    <MoneyField label="Goal type" help="Choose how you want to track your goal.">
      {(field) => <select id={field} value={kind} onChange={(event) => setKind(event.target.value as MoneyGoal['kind'])}>
        {GOAL_TYPES.map((type) => <option value={type.id} key={type.id}>{type.name}</option>)}
      </select>}
    </MoneyField>
    <MoneyField label="Goal title" help="Give yourself a clear goal you can recognise later.">
      {(field) => <input id={field} name="title" defaultValue={goal?.title} maxLength={120} required />}
    </MoneyField>
    {kind !== 'habit' && <>
      <MoneyField label="Target amount (₦)" help="The full amount you want to save or pay off.">
        {(field) => <input id={field} name="target" inputMode="decimal" defaultValue={koboInput(goal?.target_kobo)} required />}
      </MoneyField>
      <MoneyField label="Progress so far (₦)" help="Enter the amount you have already saved or paid towards the target.">
        {(field) => <input id={field} name="progress" inputMode="decimal" defaultValue={koboInput(goal?.progress_kobo)} />}
      </MoneyField>
    </>}
    <MoneyField label="Target date (optional)" help="The date you hope to reach this goal.">
      {(field) => <input id={field} name="date" type="date" defaultValue={goal?.due_on ?? ''} />}
    </MoneyField>
    <MoneyField label="Goal note (optional)" help="Keep the reason or next action here.">
      {(field) => <textarea id={field} name="note" maxLength={2000} defaultValue={goal?.note} />}
    </MoneyField>
  </MoneyForm>;
}

export function MoneyGoals({ money, back, save }: { money: Money; back: string; save: MoneyWrite }) {
  const [adding, setAdding] = useState(false);
  return <>
    <SubHeader title="Money goals" backTo={back} />
    <div className={s.body}>
      {money.goals.map((goal) => <details key={goal.id} className={s.section}>
        <summary>{goal.title}{goal.target_kobo ? ' · ' + naira(goal.progress_kobo) + ' of ' + naira(goal.target_kobo) : ''}</summary>
        <GoalForm goal={goal} save={save} />
      </details>)}
      {!money.goals.length && <p className={s.muted}>Add a goal to track what you’re working toward.</p>}
      <details className={s.section} open={adding} onToggle={(event) => setAdding(event.currentTarget.open)}>
        <summary>Add a goal</summary>
        <GoalForm save={save} after={() => setAdding(false)} />
      </details>
    </div>
  </>;
}

export function ZakatCheck({ today, back }: { today: string; back: string }) {
  type Metal = keyof typeof NISAB;
  const [metal, setMetal] = useState<Metal>('silver');
  const [result, setResult] = useState<(ReturnType<typeof calculateZakat> & { source: string; date: string; metal: Metal; year: string; price: bigint }) | null>(null);
  return <>
    <SubHeader title="Zakat check" backTo={back} />
    <div className={s.body}>
      <MoneyForm button="Check zakat" confirmation={null} onSave={(data) => {
        const savings = BigInt(requiredKobo(data, 'savings', true));
        const price = BigInt(requiredKobo(data, 'price'));
        const year = moneyField(data, 'year');
        setResult({ ...calculateZakat(savings, price, metal, year === 'yes'), source: moneyField(data, 'source'),
          date: moneyField(data, 'date'), metal, year, price });
      }}>
        <MoneyField label="Savings to check (₦)" help="Enter the eligible savings you want to check on your zakat date. Other assets and obligations can change what you owe.">
          {(id) => <input id={id} inputMode="decimal" name="savings" required />}
        </MoneyField>
        <MoneyField label="Nisab basis" help="Nisab is the minimum amount. Choose the gold or silver basis you follow.">
          {(id) => <select id={id} value={metal} onChange={(event) => setMetal(event.target.value as Metal)}>
            <option value="silver">Silver · {NISAB.silver.grams} g</option><option value="gold">Gold · {NISAB.gold.grams} g</option>
          </select>}
        </MoneyField>
        <MoneyField label={'Price per gram of ' + metal + ' (₦)'} help="Use a price in Nigerian naira for one gram on your zakat date. WMT uses the rate you enter.">
          {(id) => <input key={metal} id={id} inputMode="decimal" name="price" required />}
        </MoneyField>
        <MoneyField label="Price source" help="Name where you checked the gram price so you can verify it later.">
          {(id) => <input id={id} name="source" required maxLength={300} />}
        </MoneyField>
        <MoneyField label="Price date" help="The date the price was quoted.">
          {(id) => <input id={id} name="date" type="date" defaultValue={today} max={today} required />}
        </MoneyField>
        <MoneyField label="Has your zakat year ended?" help="Use your lunar zakat year for the savings you entered. If you are unsure, you can still check the nisab.">
          {(id) => <select id={id} name="year" defaultValue="unknown">
            <option value="unknown">I’m not sure</option><option value="yes">Yes, my zakat date has arrived</option><option value="no">No, it has not arrived</option>
          </select>}
        </MoneyField>
      </MoneyForm>
      <section aria-live="polite" className={s.section}>
        {result && <>
          <h2>{result.aboveNisab && result.year !== 'yes' ? 'Above nisab · check your zakat date'
            : 'Estimated zakat on these savings: ' + naira(result.due)}</h2>
          <p>Nisab: {naira(result.nisab)} · {NISAB[result.metal].grams} g of {result.metal} at {naira(result.price)} per gram.</p>
          <p>Price source: {result.source} · {labelMoneyDate(result.date)} {result.date.slice(0, 4)}</p>
        </>}
        <p>Threshold weights and the 2.5% lunar-year method: <a href={ZAKAT_SOURCE} target="_blank" rel="noreferrer">National Zakat Foundation</a>.</p>
      </section>
    </div>
  </>;
}
