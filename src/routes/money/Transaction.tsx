import { useState } from 'react';
import { FieldHelp, SubHeader } from '../../components/ui';
import { ENTRY_TYPES, koboInput, moneyField, requiredKobo, type EntryKind, type MoneyEntry, type MoneyWrite } from '../../lib/money';
import { NairaInput } from './Naira';
import { MoneyField, MoneyForm } from './MoneyForm';
import s from './Money.module.css';

export function Transaction({ entry, today, back, save, onDone }: {
  entry?: MoneyEntry; today: string; back: string; save: MoneyWrite; onDone: (date: string) => void;
}) {
  const [kind, setKind] = useState<EntryKind>(entry?.kind ?? 'spent');
  const [id] = useState(() => entry?.id ?? crypto.randomUUID());
  const defaultCategories: readonly string[] = ENTRY_TYPES.find((item) => item.id === kind)!.categories;
  const originalCategory = entry?.kind === kind ? entry.category : undefined;
  const categories = originalCategory && !defaultCategories.includes(originalCategory) ? [...defaultCategories, originalCategory] : defaultCategories;
  return <>
    <SubHeader title={entry ? 'Edit transaction' : 'Add a transaction'} backTo={back} />
    <div className={s.body}>
      <MoneyForm button="Save" onSave={async (data) => {
        const date = moneyField(data, 'date');
        await save('save_money_entry', {
          p_id: id, p_kind: kind, p_amount_kobo: requiredKobo(data, 'amount'), p_category: moneyField(data, 'category'),
          p_note: moneyField(data, 'note'), p_date: date,
        });
        onDone(date);
      }}>
        <div className={s.block} role="group" aria-label="Transaction type">
          <FieldHelp label={<span>Type</span>} help="Choose Spent for money out, Came in for income, or Saved for money moved to savings." />
          <div className={s.choices}>
            {ENTRY_TYPES.map((item) => <label className={s.choice} key={item.id}>
              <input type="radio" name="type" value={item.id} checked={item.id === kind} onChange={() => setKind(item.id)} />
              {item.name}
            </label>)}
          </div>
        </div>
        <MoneyField label="Amount in naira" help="How much it was. Kobo is optional.">
          {(field) => <NairaInput large id={field} name="amount" placeholder="0" defaultValue={koboInput(entry?.amount_kobo)} maxLength={24} required />}
        </MoneyField>
        <div className={s.block} role="group" aria-label="Category" key={kind}>
          <FieldHelp label={<span>Category</span>} help="Pick the label that best describes this transaction." />
          <div className={s.choices}>
            {categories.map((category, index) => <label className={s.choice} key={category}>
              <input type="radio" name="category" value={category} defaultChecked={originalCategory ? category === originalCategory : index === 0} required />
              {category}
            </label>)}
          </div>
        </div>
        <MoneyField label="Note (optional)" help="Add a few words to help you remember this transaction.">
          {(field) => <input id={field} name="note" maxLength={2000} defaultValue={entry?.note} />}
        </MoneyField>
        <MoneyField label="Date" help="Use the date the money came in, was spent or moved to savings.">
          {(field) => <input id={field} name="date" type="date" defaultValue={entry?.entry_on ?? today} max={today} required />}
        </MoneyField>
      </MoneyForm>
    </div>
  </>;
}
