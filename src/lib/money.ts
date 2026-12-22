import { useQuery } from '@tanstack/react-query';
import { useSpace } from '../app/space';
import { useAuth } from './auth';
import { supabase } from './supabase';

export const ENTRY_TYPES = [
  { id: 'spent', name: 'Spent', categories: ['Food', 'Transport', 'Family', 'Bills', 'Data', 'Charity', 'Other'] },
  { id: 'income', name: 'Came in', categories: ['Salary', 'Business', 'Gift', 'Other'] },
  { id: 'saved', name: 'Saved', categories: ['Emergency fund', 'Rent', 'Investment', 'Other'] },
] as const;

export type EntryKind = (typeof ENTRY_TYPES)[number]['id'];
export type MoneyEntry = { id: string; kind: EntryKind; amount_kobo: number; category: string; note: string; entry_on: string };
export type MoneyGoal = { id: string; kind: 'saving' | 'debt' | 'amount' | 'habit'; title: string; target_kobo: number | null; progress_kobo: number; due_on: string | null; note: string };
export type Money = {
  today: string; month: string; months: string[]; spent: string; income: string; saved: string;
  plan: { budget_kobo: number | null; income_target_kobo: number | null; savings_target_kobo: number | null; note: string } | null;
  budget_items: { category: string; amount_kobo: number; spent_kobo: string }[]; recent: MoneyEntry[]; goals: MoneyGoal[];
};
export type MoneyWrite = (action: string, args: Record<string, unknown>) => Promise<void>;

const whole = new Intl.NumberFormat('en-NG');
export function naira(kobo: string | bigint | number) {
  const n = BigInt(kobo);
  const magnitude = n < 0n ? -n : n;
  const remainder = magnitude % 100n;
  return (n < 0n ? '−' : '') + '₦' + whole.format(magnitude / 100n) + (remainder ? '.' + String(remainder).padStart(2, '0') : '');
}

export function koboInput(kobo: string | bigint | number | null | undefined) {
  if (kobo == null) return '';
  return naira(kobo).replace('₦', '');
}

/** "1250000" as "1,250,000". Anything that isn't an amount yet is left as it was typed. */
export function groupNaira(typed: string) {
  const [, whole, fraction = ''] = /^([\d,]+)(\.\d*)?$/.exec(typed.replace(/[₦\s]/g, '')) ?? [];
  const digits = whole?.replaceAll(',', '').replace(/^0+(?=\d)/, '');
  return digits ? digits.replace(/\B(?=(\d{3})+$)/g, ',') + fraction : typed;
}

export function parseNaira(value: string): bigint | null {
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const [wholeNaira, fraction = ''] = value.trim().replaceAll(',', '').split('.');
  const total = BigInt(wholeNaira!) * 100n + BigInt(fraction.padEnd(2, '0'));
  return total <= 999_999_999_999_999n ? total : null;
}

const utc = (date: string) => new Date(date + 'T00:00:00Z');
export const labelMoneyMonth = (date: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(utc(date));
export const labelMoneyDate = (date: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(utc(date));
/** "December's", for a button about one month. */
export const monthOwner = (date: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(utc(date)) + '’s';

/**
 * MONEY-PER-DAY: what's left to spend shared over the days left in the month, today included, rounded down to the
 * naira. Null for any month but the current one, when nothing is left, and when it's less than ₦1 a day.
 */
export function perDay(money: Pick<Money, 'today' | 'month'>, left: bigint): { kobo: bigint; days: number } | null {
  if (left <= 0n || money.today.slice(0, 7) !== money.month.slice(0, 7)) return null;
  const [year, month, day] = money.today.split('-').map(Number) as [number, number, number];
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate() - day + 1;
  const kobo = (left / BigInt(days) / 100n) * 100n;
  return kobo > 0n ? { kobo, days } : null;
}

export const moneyField = (data: FormData, name: string) => String(data.get(name) ?? '').trim();
/** A field that can't be saved as it is: the form says which one, marks it and goes to it. */
export class FieldProblem extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.field = field;
  }
}
export function requiredKobo(data: FormData, name: string, allowZero = false) {
  // Typed into the middle of a number, the commas can be out of place until the field is left: "5100,000".
  const parsed = parseNaira(groupNaira(moneyField(data, name)));
  if (parsed === null || (!allowZero && parsed === 0n)) throw new FieldProblem(name, 'Enter an amount in naira, like 5,000.');
  return parsed.toString();
}
export const optionalKobo = (data: FormData, name: string) => moneyField(data, name) ? requiredKobo(data, name, true) : null;

/** The month's category limits. Nothing deletes one, so one set to ₦0 is one they removed. `total` is null with none. */
export function categoryLimits(money: Pick<Money, 'budget_items'>) {
  const items = money.budget_items.filter((item) => item.amount_kobo > 0);
  return { items, total: items.length ? items.reduce((sum, item) => sum + BigInt(item.amount_kobo), 0n) : null };
}

export const ZAKAT_SOURCE = 'https://nzf.org.uk/wp-content/uploads/2020/04/NZF_Understanding-Calculating-Zakat_Guide.pdf#page=4';
export const NISAB = { gold: { grams: '87.48', hundredths: 8748n }, silver: { grams: '612.36', hundredths: 61236n } };

export function calculateZakat(savings: bigint, price: bigint, metal: keyof typeof NISAB, yearDue: boolean) {
  const threshold = price * NISAB[metal].hundredths;
  const aboveNisab = savings * 100n >= threshold;
  return {
    aboveNisab,
    nisab: (threshold + 99n) / 100n,
    due: aboveNisab && yearDue ? (savings + 20n) / 40n : 0n,
  };
}

export function useMoney(month: string | null) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const queryKey = ['money', space, user] as const;
  const query = useQuery({
    queryKey: [...queryKey, month],
    enabled: !!user,
    queryFn: async () => {
      const db = supabase();
      const settings = await db.from('space_settings').select('module_money').eq('space_id', space).single();
      if (settings.error) throw settings.error;
      if (!settings.data.module_money) return null;
      const { data, error } = await db.rpc('my_money', { p_space: space, p_month: month });
      if (error) throw error;
      return data as Money;
    },
  });
  return { ...query, space, queryKey };
}

export async function writeMoney(action: string, args: Record<string, unknown>) {
  const { error } = await supabase().rpc(action, args);
  if (error) throw error;
}
