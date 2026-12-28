import { clockLabel } from './clock';
import { naira, type Card, type Membership, type PaymentRow, type Subscription } from './membership';

/** UX-YOU: what You › Membership says about money. Every date is written the same way, and nothing here is a guess. */
const DAY = 86_400_000;

export const longDate = (at: string | number | Date) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(at));

const minutesIn = (at: number, timeZone?: string) => {
  const parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).formatToParts(at);
  const part = (type: string) => Number(parts.find((x) => x.type === type)?.value ?? 0);
  return part('hour') * 60 + part('minute');
};

/** PAID-UP-TO (FEES-JANUARY, Reviewer #830 28 Dec 01:33 and 01:43): a moment on the last paid day, which is the latest day whose
 *  close (the group's lock, 11pm unless it says otherwise) the paid time reaches. A month that ends at midnight covers the day
 *  before; one that ends at the lock, as after free days, covers that day itself; one that ends mid-afternoon covers the day
 *  before. A lock at or before 2am closes the day before it (as private.lock_at). The notice says the same with
 *  private.last_paid_day (997850): change both together. `timeZone` is the member's; the browser's when not given. */
export const lastPaidAt = (end: string | number, lock = '23:00', timeZone?: string): number => {
  const at = typeof end === 'string' ? Date.parse(end) : end;
  const [h = 23, m = 0] = lock.split(':').map(Number);
  const closes = h * 60 + m;
  return at - ((closes <= 120 ? 1 : 0) + (minutesIn(at, timeZone) >= closes ? 0 : 1)) * DAY;
};

/** PAID-UP-TO (Reviewer, #830 28 Dec 02:05): when a payment falls due. A month that ends at the group's lock says the hour,
 *  "at 11pm on 10 February 2027", so it isn't read as paying for a day already paid for; one that ends at midnight keeps
 *  "on 1 January 2027", which can't be misread. The hour is the group's own (clockLabel), never a fixed 11pm. */
export const dueOn = (at: string | number, lock = '23:00', timeZone?: string): string => {
  const when = typeof at === 'string' ? Date.parse(at) : at;
  const [h = 23, m = 0] = lock.split(':').map(Number);
  return minutesIn(when, timeZone) === h * 60 + m ? `at ${clockLabel(lock)} on ${longDate(when)}` : `on ${longDate(when)}`;
};

/** The last paid day: the last day whose lock the paid time reaches. */
export const paidUpTo = (periodEnd: string, lock?: string) => longDate(lastPaidAt(periodEnd, lock));

/** The day their access ends: the last paid day, as in "Paid up to", or the day a free trial ends. Never a day that has
 *  passed: a period that ends later today, or one given more time (D-20), still runs today. */
export const accessTo = (until: string, paid: boolean, now = Date.now(), lock?: string) =>
  longDate(paid ? Math.max(lastPaidAt(until, lock), now) : until);

/** The last day of `months` paid from `from`. As in the database, 31 January and a month is the end of February. */
export function lastPaidDay(from: Date, months: number): Date {
  const day = from.getDate();
  const end = new Date(from);
  end.setDate(1);
  end.setMonth(end.getMonth() + months);
  end.setDate(Math.min(day, new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate()));
  end.setDate(end.getDate() - 1);
  return end;
}

/** NEWCOMERS (891000; Reviewer, #830 25 Dec): someone who ticked while practising has free days that start later, on
 *  their first counted day. Until that day, the day ("2027-01-01"); else null. */
export function waitingFrom(sub: Subscription | null | undefined, now = Date.now()): string | null {
  return sub?.status === 'trialing' && sub.free_from && Date.parse(`${sub.free_from}T00:00:00`) > now ? sub.free_from : null;
}
/** "Friday 1 January". */
export const dayName = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
/** "Your 10 days start on Friday 1 January". */
export const daysStart = (from: string, days: number | null | undefined) => `Your ${days ? `${days} days` : 'free days'} start on ${dayName(from)}`;

type Price = { amount_kobo: number; months: number };
/** "₦5,000 a month", or "₦13,500 every 3 months". */
const each = (price: Price) => naira(price.amount_kobo) + (price.months === 1 ? ' a month' : ` every ${price.months} months`);

/** M-47, M-54, N-99, N-100: the hero's status in capitals, and the line under the price. */
export function membershipStatus(m: Membership | undefined, price: Price | null, now = Date.now(), lock?: string): { word: string; line: string } {
  if (!m) return { word: '…', line: '' };
  const sub = m.subscription;
  if (!sub) {
    if (m.ended || m.payments.length) return { word: 'NOT ACTIVE', line: 'Pay to start your membership again.' };
    // "New members", because someone who moved here from before doesn't get the free days.
    return { word: 'NOT STARTED YET', line: !m.plan ? '' : m.plan.trial_days > 0 && price
      ? `New members get ${m.plan.trial_days} free days, from their first check-in. After that it’s ${each(price)}.`
      : 'Your membership starts the day you pay.' };
  }
  const due = price ? naira(price.amount_kobo) : 'payment';
  switch (sub.status) {
    case 'active':
      // D-20: a renewal given more time is active with its period already over, until the new date.
      if (sub.current_period_end && Date.parse(sub.current_period_end) < now && sub.next_charge_at) {
        return { word: 'ACTIVE', line: `Your ${due} was due on ${longDate(sub.current_period_end)}. You have until ${longDate(sub.next_charge_at)} to pay.` };
      }
      return { word: 'ACTIVE', line: sub.current_period_end ? `Paid up to ${paidUpTo(sub.current_period_end, lock)}.` : '' };
    case 'trialing': {
      const ends = sub.trial_ends_at;
      // MT-05: they were here before the group had a price. Nothing is charged unless they pay.
      if (sub.under_notice && ends) {
        return { word: 'FREE FOR NOW', line: `Free for you until ${longDate(ends)}. ${price ? `After that it is ${each(price)} to stay. ` : ''}You are never charged unless you choose to pay.` };
      }
      const from = waitingFrom(sub, now);
      if (from) {
        return { word: 'NOT STARTED YET', line: `${daysStart(from, m.plan?.trial_days)}.${price ? ` After that, there’s an administrative fee of ${each(price)} to keep the platform and community running.` : ''}` };
      }
      if (!ends) return { word: 'FREE TRIAL', line: '' };
      const left = Math.ceil((Date.parse(ends) - now) / DAY);
      return {
        word: left > 1 ? `FREE TRIAL · ${left} DAYS LEFT` : 'FREE TRIAL · LAST DAY',
        line: `Your first payment is due ${dueOn(ends, lock)}, when your free trial ends.${price ? ` After that it’s ${each(price)}.` : ''}`,
      };
    }
    case 'past_due':
    case 'blocked': {
      // PAY-WRONG: a card that was tried and refused is named, so it's clear what to change.
      const old = m.card && cardExpiry(m.card, now);
      const was = m.refused && m.card?.last4 ? `We couldn’t take your ${due} from your ${cardName(m.card)}${old ? ', which has expired' : ''}.`
        : sub.current_period_end ? `Your ${due} was due on ${longDate(sub.current_period_end)}.`
        : sub.trial_ends_at ? `Your free trial ended on ${longDate(sub.trial_ends_at)}, and your first ${due} is due.` : `Your ${due} is due.`;
      if (sub.refunded_kobo) {
        const back = `Your ${naira(sub.refunded_kobo)} was refunded.`;
        return sub.status === 'blocked' ? { word: 'OVERDUE', line: `${back} You can’t tick until you pay. Your history stays safe either way.` }
          : { word: 'PAYMENT DUE', line: `${back} To keep ticking, pay ${sub.grace_ends_at ? `by ${longDate(sub.grace_ends_at)}` : 'now'}.` };
      }
      const again = m.refused && !old && sub.next_charge_at && Date.parse(sub.next_charge_at) > now ? ` We’ll try the card again on ${longDate(sub.next_charge_at)}.` : '';
      if (sub.status === 'blocked') return { word: 'OVERDUE', line: `${was} You can’t tick until you pay. Your history stays safe either way.` };
      return { word: 'PAYMENT DUE', line: `${was} Pay ${sub.grace_ends_at ? `by ${longDate(sub.grace_ends_at)}` : 'now'} to keep ticking.${again} Your history stays safe either way.` };
    }
    case 'paused':
      return { word: 'PAUSED', line: 'Your membership is paused.' };
    case 'cancelled': {
      const until = sub.current_period_end ?? sub.trial_ends_at;
      return { word: 'CANCELLED', line: until ? `Your access runs to ${accessTo(until, Boolean(sub.current_period_end), now, lock)}. No more payments.` : 'No more payments.' };
    }
    default:
      return { word: 'NOT ACTIVE', line: '' };
  }
}

/** PAY-WRONG: "November 2026" when the card has expired by `by`, else null. A card works to the end of its month. */
export function cardExpiry(card: Card, by: number): string | null {
  if (!card.exp_month || !card.exp_year || Date.UTC(card.exp_year, card.exp_month, 1) > by) return null;
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(card.exp_year, card.exp_month - 1, 1)));
}

/** PAY-WRONG: a payment started and not arrived. We can't tell a transfer on its way from a closed window, so it says both. */
export function waitingLine(createdAt: string, timeZone: string, now = Date.now()): string {
  const show = (options: Intl.DateTimeFormatOptions, at: number) => new Intl.DateTimeFormat('en-GB', { ...options, timeZone }).format(new Date(at));
  const at = Date.parse(createdAt);
  const day = { day: 'numeric', month: 'long' } as const;
  return `You started a payment ${show(day, at) === show(day, now) ? 'today' : 'yesterday'} at ${show({ hour: 'numeric', minute: '2-digit', hour12: true }, at).replace(/\s/g, '')}, and it hasn’t arrived. ${SENT_ALREADY} If you didn’t send it, you can pay now.`;
}
export const SENT_ALREADY = 'If you’ve already sent the money, don’t pay again: this page shows it when it arrives.';

/** M-52: what a first payment buys and when, said above Pay. FREE-DAYS (Muheez): paid in the free days, the months start when those end. */
export function firstPaymentTerms(price: Price, sub: Subscription | null, now = new Date(), waiting: string | null = null, lock?: string): string[] {
  const one = price.months === 1;
  // `waiting`: before the first check-in, when their free days would end if they started today.
  const free = !sub && waiting ? waiting : sub?.status === 'trialing' && sub.trial_ends_at && Date.parse(sub.trial_ends_at) > now.getTime() ? sub.trial_ends_at : null;
  // PAID-UP-TO: after free days, the paid months start the day after the last free day and run to the last day whose lock the
  // paid time reaches (free days that end at the 11pm lock on 10 January: 11 January to 10 February).
  const bought = `${one ? 'month starts' : `${price.months} months start`} ${free ? `on ${longDate(lastPaidAt(free, lock) + DAY)}` : 'today'} and ${one ? 'runs' : 'run'} to ${longDate(free ? lastPaidAt(lastPaidDay(new Date(free), price.months).getTime() + DAY, lock) : lastPaidDay(now, price.months))}`;
  return [
    ...(free && !sub ? ['You don’t have to pay yet: your free days start at your first check-in. If you pay now, you keep them.'] : free ? [`You don’t have to pay yet: it’s free until ${longDate(free)}. If you pay now, you keep those free days.`] : []),
    `Pay ${naira(price.amount_kobo)} today and your ${bought}.${free && !sub ? ' If your first check-in is after today, both dates move on.' : ''} This payment can’t be refunded if you leave early.`,
  ];
}

const CHANNEL: Record<string, string> = {
  card: 'Card', bank_transfer: 'Bank transfer', ussd: 'USSD', bank: 'Bank account', mobile_money: 'Mobile money', qr: 'QR code',
};
/** N-99: what a payment was for and how it was paid, for its receipt. */
export const paidFor = (payment: PaymentRow) =>
  payment.kind === 'early_exit' ? 'Early-exit charge' : payment.kind === 'other' ? (payment.amount_kobo === 5000 ? 'Card check' : 'Other payment') : 'Membership';
export const paidHow = (payment: PaymentRow) => (payment.channel && CHANNEL[payment.channel]) || null;

export const cardName = (card: { card_brand: string | null; last4: string | null }) =>
  `${card.card_brand ? card.card_brand[0]!.toUpperCase() + card.card_brand.slice(1) : 'Card'} ending ${card.last4}`;
