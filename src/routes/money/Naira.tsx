import { useState, type CSSProperties, type InputHTMLAttributes } from 'react';
import { groupNaira, naira } from '../../lib/money';
import s from './Money.module.css';

/** M-18: an amount on one line, always. A longer one is drawn smaller, so it never breaks part-way through the number. */
export function Amount({ kobo, columns = 1, className }: { kobo: string | bigint | number; columns?: number; className?: string | undefined }) {
  const text = naira(kobo);
  return <span className={[s.amountText, className].filter(Boolean).join(' ')} style={{ '--chars': text.length, '--columns': columns } as CSSProperties}>{text}</span>;
}

/** M-42: an amount to type, with its ₦ in the field and its thousands marked as they're typed. */
export function NairaInput({ defaultValue = '', large, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { defaultValue?: string; large?: boolean }) {
  const [value, setValue] = useState(defaultValue);
  return <span className={`${s.nairaField} ${large ? s.large : ''}`}>
    <span aria-hidden="true">₦</span>
    <input {...rest} inputMode="decimal" autoComplete="off" value={value}
      onChange={(event) => {
        const { value: typed, selectionStart } = event.target;
        // Only at the end: rewriting the middle of a number would move where she's typing.
        setValue(selectionStart === typed.length ? groupNaira(typed) : typed);
      }}
      onBlur={() => setValue((now) => groupNaira(now))} />
  </span>;
}

/** Spent of limit, saved of target. `limit`: past 80% it warns and past 100% it's over; without it, more is better. */
export function AmountBar({ done, of, label, limit }: { done: string | bigint | number; of: string | bigint | number; label: string; limit?: boolean }) {
  const total = BigInt(of);
  const percent = total > 0n ? Number((BigInt(done) * 100n) / total) : BigInt(done) > 0n ? 100 : 0;
  const tone = !limit || percent < 80 ? '' : BigInt(done) > total ? s.over : s.near;
  return <span className={s.bar} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percent)}>
    <span className={tone} style={{ width: Math.min(100, percent) + '%' }} />
  </span>;
}
