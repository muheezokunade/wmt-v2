import type { Subscription } from './membership';
import { lastPaidAt } from './membershipWords';

/** YOU-LOOK (approved by Muheez, 22 Dec): each row on You leads with its live fact. Nothing is claimed that isn't known. */
export type Fact = { fact?: string; rest: string; due?: boolean };

const short = (at: string | number, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone }).format(new Date(at));
/** The last paid day, as Membership says it ("Paid up to", lastPaidAt), in their own time zone, and never a day that has passed. */
const lastPaid = (periodEnd: string, timeZone: string, now: number, lock?: string) => short(Math.max(lastPaidAt(periodEnd, lock, timeZone), now), timeZone);

/** "Paid to 14 Jan". `undefined` while it's loading or when it couldn't be read: then the row only says what's inside. */
export function membershipFact(sub: Subscription | null | undefined, exempt: boolean, timeZone: string, now = Date.now(), trialDays?: number | null, noFee = false, lock?: string): Fact {
  const rest = 'plan and receipts';
  if (exempt) return { fact: 'No fee', rest: 'you help run this group' };
  // NO-FEE (930000): an ordinary member the owner has made free.
  if (noFee) return { fact: 'No fee', rest: 'set by the owner' };
  switch (sub?.status) {
    case 'active':
      if (!sub.current_period_end) return { fact: 'Active', rest };
      // Past the paid time with a later date: the renewal was moved (an extension), so say when it's due.
      return Date.parse(sub.current_period_end) < now
        ? { fact: sub.next_charge_at ? `Payment due ${short(sub.next_charge_at, timeZone)}` : 'Payment due', rest, due: true }
        : { fact: `Paid to ${lastPaid(sub.current_period_end, timeZone, now, lock)}`, rest };
    case 'trialing': {
      // NEWCOMERS (891000): their free days start later, on their first counted day: "Your 10 days start 1 Jan".
      if (sub.free_from && Date.parse(`${sub.free_from}T00:00:00`) > now) {
        return { fact: `Your ${trialDays ? `${trialDays} days` : 'free days'} start ${short(`${sub.free_from}T12:00:00Z`, 'UTC')}`, rest: 'plan and payments' };
      }
      const until = sub.trial_ends_at ? ` to ${short(sub.trial_ends_at, timeZone)}` : '';
      // FEE-WORDS: "Your 10 days", from the group's number; FIRST-DAY: not started yet, the day they start.
      const days = trialDays ? `${trialDays} days` : 'free days';
      return { fact: sub.under_notice ? `Free${until}` : `Your ${days}${until.replace(/^ to /, ', to ')}`, rest: 'plan and payments' };
    }
    case 'past_due':
    case 'blocked':
      return { fact: 'Payment due', rest, due: true };
    case 'cancelled': {
      if (sub.current_period_end) return { fact: `Ends ${lastPaid(sub.current_period_end, timeZone, now, lock)}`, rest };
      return { fact: sub.trial_ends_at ? `Ends ${short(sub.trial_ends_at, timeZone)}` : 'Cancelled', rest };
    }
    default:
      return { rest: 'Plan, payments and receipts' };
  }
}

export function leaveFact(left: number | undefined): Fact {
  return left === undefined ? { rest: 'Leave days, pardons and support' } : { fact: `${left} leave ${left === 1 ? 'day' : 'days'}`, rest: 'pardons, support' };
}

export function medalsFact(earned: number | undefined): Fact {
  if (earned === undefined) return { rest: 'Belts and milestones' };
  return earned === 0 ? { rest: 'Every belt and milestone still ahead' } : { fact: `${earned} earned`, rest: 'belts and milestones' };
}

/**
 * How the buddy's day is going, or null when it can't be shown. "On track" only when everything is done: at 80% a
 * must-do can still be open, and then the day would be missed.
 */
export function buddyToday(pct: number | null | undefined, apart = false): string | null {
  if (pct === null || pct === undefined) return null;
  // SAYS-OTHERWISE 7: from the prayers' start date 100% is her own actions; a prayer may still be open, unseen by the buddy.
  return pct >= 100 && !apart ? 'on track today' : `${pct}% today`;
}

export type DayBox = { date: string; letter: string; said: string; state?: 'on' | 'missed' | 'off' | 'today' };
const counted = (s: string | undefined) => s === 'met' || s === 'perfect' || s === 'missed';

/** The seven days ending today, for the boxes on You. */
export function lastSevenDays(day: string, results: Array<{ day: string; status: string }>): DayBox[] {
  const end = Date.parse(`${day}T00:00:00Z`);
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(end - (6 - i) * 86_400_000);
    const iso = date.toISOString().slice(0, 10);
    const status = results.find((r) => r.day === iso)?.status;
    const name = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(date);
    const on = status === 'met' || status === 'perfect';
    const said = iso === day ? 'today' : on ? 'on track' : status === 'missed' ? 'missed' : status ? "didn't count" : 'no result';
    return { date: iso, letter: name[0]!, said: `${name}: ${said}`, state: iso === day ? 'today' : on ? 'on' : status === 'missed' ? 'missed' : status ? 'off' : undefined };
  });
}

/**
 * "6 of 6 days on track": out of the days that counted, not out of 7. With none yet, what is true instead.
 * `fresh`: no day has ever counted for this member; `starts`: the goals are set, and `today` has actions.
 */
export function lastSevenLine(results: Array<{ day: string; status: string }>, day: string, member: { fresh: boolean; starts: boolean; today: boolean; later?: string | null }): string {
  const before = results.filter((r) => r.day < day && counted(r.status));
  if (before.length) return `${before.filter((r) => r.status !== 'missed').length} of ${before.length} ${before.length === 1 ? 'day' : 'days'} on track`;
  // NEWCOMERS: practising until the season's first day ("Friday 1 January").
  if (member.later) return `Your first day is ${member.later}`;
  if (!member.fresh) return 'No days counted';
  if (member.today) return 'Your first day is today';
  return member.starts ? 'Your first day is tomorrow' : 'No days yet';
}
