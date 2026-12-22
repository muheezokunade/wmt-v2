import { useState } from 'react';
import { FieldHelp, SubHeader } from '../../components/ui';
import { calculateZakat, labelMoneyDate, moneyField, naira, NISAB, requiredKobo, ZAKAT_SOURCE } from '../../lib/money';
import { MoneyField, MoneyForm } from './MoneyForm';
import { NairaInput } from './Naira';
import s from './Money.module.css';

type Metal = keyof typeof NISAB;
type Held = 'yes' | 'no' | 'unknown';
type Result = ReturnType<typeof calculateZakat> & { date: string; metal: Metal; held: Held; price: bigint };
const HELD: { id: Held; name: string }[] = [{ id: 'yes', name: 'Yes' }, { id: 'no', name: 'No' }, { id: 'unknown', name: 'Not sure' }];

function answer({ aboveNisab, held, due }: Result) {
  if (!aboveNisab) return { title: 'These savings on their own are below nisab', line: 'Nisab is the least that zakat is due on. Gold, silver or business stock can change that.' };
  if (held === 'yes') return { title: 'Estimated zakat on these savings: ' + naira(due), line: 'That’s 2.5%.' };
  return { title: held === 'no' ? 'Not due yet' : 'Check your date', line: 'Your savings are above nisab. Zakat is due once you’ve held them for a full Islamic year.' };
}

/** N-61: two questions and today's price. Nothing here is saved or sent. */
export function ZakatCheck({ today, back }: { today: string; back: string }) {
  const [metal, setMetal] = useState<Metal>('silver');
  const [result, setResult] = useState<Result | null>(null);
  const said = result && answer(result);
  return <>
    <SubHeader title="Zakat check" backTo={back} />
    <div className={s.body}>
      <p className={s.intro}>See whether zakat is due on your savings. Your answers aren’t saved.</p>
      <MoneyForm button="Check zakat" confirmation={null} onSave={(data) => {
        const savings = BigInt(requiredKobo(data, 'savings', true));
        const price = BigInt(requiredKobo(data, 'price'));
        const held = moneyField(data, 'held') as Held;
        setResult({ ...calculateZakat(savings, price, metal, held === 'yes'), date: moneyField(data, 'date') || today, metal, held, price });
      }}>
        <MoneyField label="How much have you saved?" help="The savings you want to check. Gold, business stock and debts can change what you owe.">
          {(id) => <NairaInput id={id} name="savings" required />}
        </MoneyField>
        <div className={s.block} role="group" aria-label="Have you held it for a full Islamic year?">
          <FieldHelp label={<span>Have you held it for a full Islamic year?</span>} help="An Islamic year is about 354 days. It starts when your savings first reach nisab, the least that zakat is due on." />
          <div className={s.choices}>
            {HELD.map(({ id, name }) => <label className={s.choice} key={id}><input type="radio" name="held" value={id} defaultChecked={id === 'unknown'} />{name}</label>)}
          </div>
        </div>
        <MoneyField label={`Today’s price for 1 gram of ${metal}`} help={`Search for “${metal} price per gram in naira”. It’s used to work out nisab.`}>
          {(id) => <NairaInput key={metal} id={id} name="price" required />}
        </MoneyField>
        <details className={s.more}>
          <summary>Use gold, or a price from another day</summary>
          <MoneyField label="Work out nisab with" help="Scholars use silver or gold. Silver gives the lower amount. Choose the one you follow.">
            {(id) => <select id={id} value={metal} onChange={(event) => setMetal(event.target.value as Metal)}>
              <option value="silver">Silver, {NISAB.silver.grams} g</option><option value="gold">Gold, {NISAB.gold.grams} g</option>
            </select>}
          </MoneyField>
          <MoneyField label="Date of the price" help="Change it if you’re checking for an earlier zakat date.">
            {(id) => <input id={id} name="date" type="date" defaultValue={today} max={today} />}
          </MoneyField>
        </details>
      </MoneyForm>
      <section aria-live="polite" className={result ? s.section : undefined}>
        {result && said && <>
          <h2>{said.title}</h2>
          <p>{said.line}</p>
          <p className={s.muted}>Nisab is {naira(result.nisab)}: {NISAB[result.metal].grams} g of {result.metal} at {naira(result.price)} a gram on {labelMoneyDate(result.date)} {result.date.slice(0, 4)}.</p>
        </>}
      </section>
      <p className={s.muted}>We use the {metal} threshold and 2.5%. Method: <a href={ZAKAT_SOURCE} target="_blank" rel="noreferrer">National Zakat Foundation</a>.</p>
    </div>
  </>;
}
