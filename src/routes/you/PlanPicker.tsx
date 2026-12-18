import { naira, perMonthKobo, planName, planSaving, type PlanOption } from '../../lib/membership';
import p from './Plans.module.css';

/** PLANS-UI (Muheez, 18 Dec): 12 months is the best value, 6 months the popular one. */
const TAG: Record<number, string> = { 12: 'Best value', 6: 'Popular' };

/**
 * PLANS-01: the plans to choose from, as cards (PLANS-UI, Muheez 18 Dec). Each card is a label around a real radio,
 * so it's still a radio group for screen readers and the keyboard, and a tap anywhere on the card picks it. It shows
 * the plan, its big price, the price a month and the saving against monthly. Used for a first payment (choose) and
 * to move to a longer plan (only the longer ones are passed in).
 */
export function PlanPicker({ legend, plans, monthlyKobo, value, onChange, disabled = false, quietLegend = false }: {
  legend: string; plans: PlanOption[]; monthlyKobo: number; value: string | null; onChange: (id: string) => void; disabled?: boolean;
  /** The section's heading already says it: the legend is for screen readers only. */
  quietLegend?: boolean;
}) {
  return (
    <fieldset className={`${p.options} ${quietLegend ? p.quiet : ''}`} disabled={disabled}>
      <legend>{legend}</legend>
      <div className={p.grid}>
        {plans.map((plan) => {
          const saving = planSaving(plan, monthlyKobo);
          const tag = TAG[plan.months];
          return (
            <label key={plan.id} className={p.card} data-tag={tag ? plan.months : undefined}>
              <input className={p.radio} type="radio" name={legend} value={plan.id} checked={value === plan.id} onChange={() => onChange(plan.id)} />
              {tag && <span className={p.tag}>{tag}</span>}
              <span className={p.check} aria-hidden="true">
                <svg viewBox="0 0 16 16" width="12" height="12"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>
              <span className={p.name}>{planName(plan.months)}</span>
              <span className={p.price}>{naira(plan.amount_kobo)}</span>
              <span className={p.detail}>{plan.months === 1 ? 'Paid each month' : `${naira(perMonthKobo(plan))} a month`}</span>
              {saving ? <span className={p.saving}>{saving}</span> : <span className={p.savingNone} aria-hidden="true" />}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
