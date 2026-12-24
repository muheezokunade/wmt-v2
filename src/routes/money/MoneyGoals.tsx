import { useState } from 'react';
import { SubHeader } from '../../components/ui';
import { koboInput, labelMoneyDate, moneyField, naira, optionalKobo, requiredKobo, type Money, type MoneyGoal, type MoneyWrite } from '../../lib/money';
import { MoneyField, MoneyForm } from './MoneyForm';
import { AmountBar, NairaInput } from './Naira';
import s from './Money.module.css';

const percent = (goal: MoneyGoal) => Math.min(100, Math.floor((goal.progress_kobo * 100) / (goal.target_kobo || 1)));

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
      <MoneyField label="Target amount" help="The full amount you want to save or pay off.">
        {(field) => <NairaInput id={field} name="target" defaultValue={koboInput(goal?.target_kobo)} required />}
      </MoneyField>
      <MoneyField label="Progress so far" help="Enter the amount you have already saved or paid towards the target.">
        {(field) => <NairaInput id={field} name="progress" defaultValue={koboInput(goal?.progress_kobo)} />}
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
    <SubHeader title="Savings goals" backTo={back} />
    <div className={s.body}>
      {money.goals.map((goal) => <details key={goal.id} className={s.section}>
        <summary>
          <span className={s.progress}>
            <strong>{goal.title}</strong>
            {goal.target_kobo ? <>
              <AmountBar done={goal.progress_kobo} of={goal.target_kobo} label={goal.title + ' progress'} />
              <span className={s.oneLine}>{naira(goal.progress_kobo)} of {naira(goal.target_kobo)} · {percent(goal)}%</span>
            </> : null}
            {goal.due_on && <span>By {labelMoneyDate(goal.due_on)} {goal.due_on.slice(0, 4)}</span>}
          </span>
        </summary>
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
