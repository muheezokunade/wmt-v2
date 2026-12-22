import { useRef, useState } from 'react';
import { FieldHelp, SubHeader } from '../../components/ui';
import { categoryLimits, ENTRY_TYPES, koboInput, labelMoneyMonth, moneyField, naira, optionalKobo, requiredKobo, type Money, type MoneyWrite } from '../../lib/money';
import { MoneyField, MoneyForm } from './MoneyForm';
import { AmountBar, NairaInput } from './Naira';
import s from './Money.module.css';

function Progress({ name, done, of, limit }: { name: string; done: string; of: number | bigint | null | undefined; limit?: boolean }) {
  return <div className={s.progress}>
    <p><strong>{name}</strong><span>{naira(done)}{of == null ? '' : ' of ' + naira(of)}</span></p>
    {of != null && <AmountBar done={done} of={of} label={name + ': ' + naira(done) + ' of ' + naira(of)} limit={limit ?? false} />}
  </div>;
}

/** N-60: a month's limit, income, savings and categories, in one place. Budget and Plan were two screens for it. */
export function MoneyPlan({ money, back, save }: { money: Money; back: string; save: MoneyWrite }) {
  const [adding, setAdding] = useState(false);
  const { items, total: byCategory } = categoryLimits(money);
  const limit = money.plan?.budget_kobo ?? byCategory;
  // Said here, because a form goes away once its limit is added or removed.
  const [said, setSaid] = useState<string | null>(null);
  const saidRef = useRef<HTMLParagraphElement>(null);
  const { income_target_kobo: income, savings_target_kobo: savings } = money.plan ?? {};
  const started = limit != null || income != null || savings != null;
  const free = [...new Set<string>([...ENTRY_TYPES[0].categories, ...money.recent.filter((entry) => entry.kind === 'spent').map((entry) => entry.category)])]
    .filter((category) => !items.some((item) => item.category === category));
  const setCategory = async (category: string, amount: string, isNew = false) => {
    setSaid(null);
    await save('set_money_budget_item', { p_month: money.month, p_category: category, p_amount: amount });
    const removed = amount === '0';
    setSaid(removed ? `${category} limit removed.` : `${category} limit saved.`);
    if (removed || isNew) window.setTimeout(() => saidRef.current?.focus());
  };
  return <>
    <SubHeader title="Monthly plan" subline={labelMoneyMonth(money.month)} backTo={back} />
    <div className={s.body}>
      {started ? <section className={s.lookPanel} aria-label="So far this month">
        <Progress name="Spent" done={money.spent} of={limit} limit />
        <Progress name="Saved" done={money.saved} of={savings} />
        <Progress name="Came in" done={money.income} of={income} />
      </section> : <p className={s.intro}>Set a limit for the month and we’ll show how you’re doing.</p>}

      <MoneyForm button="Save plan" onSave={async (data) => {
        // Read all three before saving any, so a mistake in one never saves half a plan.
        const [budget, expected, target] = ['budget', 'income', 'saving'].map((name) => optionalKobo(data, name));
        await save('save_money_month', { p_month: money.month, p_section: 'budget', p_budget: budget, p_income: null, p_savings: null, p_note: null });
        await save('save_money_month', { p_month: money.month, p_section: 'plan', p_budget: null, p_income: expected, p_savings: target, p_note: moneyField(data, 'note') });
      }}>
        <MoneyField label="Spending limit" help="The most you want to spend this month. Leave it empty to add up your category limits instead.">
          {(id) => <NairaInput id={id} name="budget" defaultValue={koboInput(money.plan?.budget_kobo)} placeholder={items.length ? koboInput(byCategory) : 'e.g. 200,000'} />}
        </MoneyField>
        <MoneyField label="Expected income" help="What you expect to come in this month.">
          {(id) => <NairaInput id={id} name="income" defaultValue={koboInput(income)} />}
        </MoneyField>
        <MoneyField label="Savings target" help="How much you want to put aside this month.">
          {(id) => <NairaInput id={id} name="saving" defaultValue={koboInput(savings)} />}
        </MoneyField>
        <MoneyField label="Note (optional)" help="What you want to do differently with your money this month.">
          {(id) => <textarea id={id} name="note" maxLength={2000} rows={2} defaultValue={money.plan?.note} />}
        </MoneyField>
      </MoneyForm>

      <h2>Limits by category</h2>
      <p ref={saidRef} role="status" tabIndex={-1} className={s.saidHere}>{said}</p>
      {items.map((item) => <details key={item.category} className={s.section}>
        <summary>
          <span className={s.progress}>
            <span className={s.progressLine}><strong>{item.category}</strong><span>{naira(item.spent_kobo)} of {naira(item.amount_kobo)}</span></span>
            <AmountBar done={item.spent_kobo} of={item.amount_kobo} label={item.category + ' spending'} limit />
          </span>
        </summary>
        <MoneyForm key={money.month} secondary confirmation={null} button="Save limit" onSave={(data) => setCategory(item.category, requiredKobo(data, 'amount', true))}>
          <MoneyField label={'Limit for ' + item.category} help="Set it to 0 to remove this limit.">
            {(id) => <NairaInput id={id} name="amount" defaultValue={koboInput(item.amount_kobo)} required />}
          </MoneyField>
        </MoneyForm>
      </details>)}
      {free.length > 0 && <details className={s.section} open={adding} onToggle={(event) => setAdding(event.currentTarget.open)}>
        <summary>Add a category limit</summary>
        <MoneyForm key={free.join()} secondary confirmation={null} button="Save limit" onSave={(data) => setCategory(moneyField(data, 'category'), requiredKobo(data, 'amount'), true)}>
          <div className={s.block} role="group" aria-label="Category">
            <FieldHelp label={<span>Category</span>} help="The same ones you choose when you add a transaction, so what you spend counts here." />
            <div className={s.choices}>
              {free.map((category, index) => <label className={s.choice} key={category}>
                <input type="radio" name="category" value={category} defaultChecked={index === 0} required />{category}
              </label>)}
            </div>
          </div>
          <MoneyField label="Limit for the month" help="The most you want to spend on it this month.">
            {(id) => <NairaInput id={id} name="amount" required />}
          </MoneyField>
        </MoneyForm>
      </details>}
    </div>
  </>;
}
