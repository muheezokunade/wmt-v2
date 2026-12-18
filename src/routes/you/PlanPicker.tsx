import { naira, perMonthKobo, planName, planSaving, type PlanOption } from '../../lib/membership';
import p from './Plans.module.css';

/**
 * PLANS-01: the plans as a radio group: name, price, price a month and the saving against monthly.
 * Used for a first payment (choose) and to move to a longer plan (only the longer ones are passed in).
 */
export function PlanPicker({ legend, plans, monthlyKobo, value, onChange, disabled = false, quietLegend = false }: {
  legend: string; plans: PlanOption[]; monthlyKobo: number; value: string | null; onChange: (id: string) => void; disabled?: boolean;
  /** The section's heading already says it: the legend is for screen readers only. */
  quietLegend?: boolean;
}) {
  return (
    <fieldset className={`${p.options} ${quietLegend ? p.quiet : ''}`} disabled={disabled}>
      <legend>{legend}</legend>
      {plans.map((plan) => {
        const saving = planSaving(plan, monthlyKobo);
        return (
          <label key={plan.id} className={p.option}>
            <input type="radio" name={legend} value={plan.id} checked={value === plan.id} onChange={() => onChange(plan.id)} />
            <span className={p.name}>{planName(plan.months)}</span>
            <span className={p.price}>{naira(plan.amount_kobo)}</span>
            <span className={p.detail}>
              {plan.months === 1 ? 'Paid each month' : `${naira(perMonthKobo(plan))} a month, paid every ${plan.months} months`}
              {saving && <> · <span className={p.saving}>{saving}</span></>}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
