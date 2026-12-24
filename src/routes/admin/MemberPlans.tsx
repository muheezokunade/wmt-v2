import { notLoaded } from '../../lib/loaded';
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LoadError, Button } from '../../components/ui';
import {
  fetchPlanChoices, fetchPlanHistory, naira, perMonthKobo, planName, planSaving, saveMemberPlans, type PlanChange,
} from '../../lib/membership';
import s from './Payments.module.css';

/**
 * PLANS-01: Admin → Payments → Plans. The owner sets the 3, 6 and 12-month prices (or takes one off); monthly stays
 * with the Space's fee. A new price is for new payments only: members already on a plan keep its price. Every change
 * is in the history below (and the audit log). Admins can see it; only the owner saves.
 */
const LENGTHS = [3, 6, 12] as const;
const plansKey = (spaceId: string) => ['admin-member-plans', spaceId] as const;

function changeLine(change: PlanChange): string {
  const when = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(change.at));
  const from = change.from_kobo === null ? 'off' : naira(change.from_kobo);
  const to = change.to_kobo === null ? 'off' : naira(change.to_kobo);
  return `${when} · ${change.actor_name} · ${planName(change.months)}: ${from} → ${to}`;
}

export function MemberPlans({ spaceId, owner }: { spaceId: string; owner: boolean }) {
  const client = useQueryClient();
  const plans = useQuery({ queryKey: plansKey(spaceId), queryFn: async () => {
    const [choices, history] = await Promise.all([fetchPlanChoices(spaceId), fetchPlanHistory(spaceId)]);
    return { choices, history };
  } });
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; error: boolean }>();

  if (notLoaded(plans)) return <section className={s.body} aria-label="Plans"><h2>Plans</h2><LoadError what="the plans" reads={[plans]} /></section>;
  if (!plans.data) return null;
  const monthly = plans.data.choices.plans.find((plan) => plan.months === 1);
  const current = (months: number) => plans.data.choices.plans.find((plan) => plan.months === months);
  const value = (months: number) => draft[months] ?? (current(months) ? String(current(months)!.amount_kobo / 100) : '');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResult(undefined);
    const prices = LENGTHS.map((months) => {
      const text = value(months).replace(/[,\s₦]/g, '');
      return { months, amount_kobo: text === '' ? null : Math.round(Number(text) * 100) };
    });
    if (prices.some((price) => price.amount_kobo !== null && (!Number.isFinite(price.amount_kobo) || price.amount_kobo <= 0))) {
      setResult({ text: 'Enter each price in naira, or leave it empty to take that plan off.', error: true });
      return;
    }
    setBusy(true);
    try {
      await saveMemberPlans(spaceId, prices);
      setDraft({});
      setResult({ text: 'Plans saved. New prices are for new payments: members already on a plan keep its price.', error: false });
      await client.invalidateQueries({ queryKey: plansKey(spaceId) });
      await client.invalidateQueries({ queryKey: ['plan-choices', spaceId] });
    } catch (e) {
      const reason = (e as { reason?: string }).reason;
      setResult({ error: true, text: reason === 'bad_price'
        ? 'Each price must be in whole naira, and no more than paying monthly for the same months.'
        : reason === 'owner_required' ? 'Only the group owner can change prices.' : 'Couldn’t save the plans. Nothing changed. Please try again.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={s.body} aria-labelledby="member-plans-h">
      <h2 id="member-plans-h">Plans</h2>
      <p>Monthly is {monthly ? naira(monthly.amount_kobo) : 'not set'} (the group’s fee). Members choose a plan at their first payment, and can
        move to a longer one from their next payment. Leaving early is never refunded.</p>
      <form className={s.member} onSubmit={(event) => void save(event)}>
        {LENGTHS.map((months) => {
          const id = `plan-price-${months}`;
          const kobo = Math.round(Number(value(months).replace(/[,\s₦]/g, '')) * 100);
          const preview = value(months) !== '' && Number.isFinite(kobo) && kobo > 0 && monthly
            ? `${naira(perMonthKobo({ months, amount_kobo: kobo }))} a month${planSaving({ months, amount_kobo: kobo }, monthly.amount_kobo) ? ` · ${planSaving({ months, amount_kobo: kobo }, monthly.amount_kobo)}` : ''}`
            : 'Off: members can’t choose it.';
          return (
            <p key={months}>
              <label htmlFor={id}>{planName(months)}, in naira</label>
              <input id={id} inputMode="numeric" value={value(months)} disabled={!owner || busy} aria-describedby={`${id}-help`}
                onChange={(event) => setDraft((old) => ({ ...old, [months]: event.target.value }))} />
              <span id={`${id}-help`}>{preview}</span>
            </p>
          );
        })}
        {owner ? <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save plans'}</Button>
          : <p>Only the group owner can change prices.</p>}
        {result && <p role={result.error ? 'alert' : 'status'}>{result.text}</p>}
      </form>
      <h3>Changes</h3>
      {plans.data.history.length ? <ul>{plans.data.history.map((change) => <li key={change.at + change.months}>{changeLine(change)}</li>)}</ul>
        : <p>No changes yet.</p>}
    </section>
  );
}
