import { deadlineWords } from './deadlineWords';
import { naira, type Card, type Membership, type PaymentRow, type Subscription } from './membership';

/** UX-YOU: what You › Membership says about money. Every date is written the same way, and nothing here is a guess. */
const DAY = 86_400_000;

export { deadlineWords };

export const longDate = (at: string | number | Date) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(at));

/** FEE-WORDS (Muheez, 25 Dec): "your 10 days", from the group's own number of free days. */
export const tenDaysWords = (days?: number | null) => (days ? `${days} days` : 'free days');
/** "Friday 1 January", in the member's zone. */
export const dayWords = (at: string | number | Date, timeZone = 'Africa/Lagos') =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone }).format(new Date(at));
/** FEE-WORDS (Reviewer, 25 Dec 13:57): before and during the 10 days the big words are the days, not the money. */
export type Big = { value: string; unit: string };

/** The last paid day: the next payment is taken the day after it. */
export const paidUpTo = (periodEnd: string) => longDate(Date.parse(periodEnd) - DAY);

/** The day their access ends: the last paid day, as in "Paid up to", or the day a free trial ends. Never a day that has
 *  passed: a period that ends later today, or one given more time (D-20), still runs today. */
export const accessTo = (until: string, paid: boolean, now = Date.now()) => longDate(paid ? Math.max(Date.parse(until) - DAY, now) : until);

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
export function membershipStatus(m: Membership | undefined, price: Price | null, now = Date.now(), timeZone = 'Africa/Lagos'): { word: string; line: string; big?: Big } {
  if (!m) return { word: '…', line: '' };
  const sub = m.subscription;
  if (!sub) {
    if (m.ended || m.payments.length) return { word: 'NOT ACTIVE', line: price ? `To come back, pay the ${naira(price.amount_kobo)} administrative fee. It starts a new month from today.` : 'Pay to start your membership again.' };
    // "New members", because someone who moved here from before doesn't get the free days.
    return !m.plan ? { word: 'NOT STARTED YET', line: '' } : m.plan.trial_days > 0 && price
      ? { word: 'NOT STARTED YET', big: { value: String(m.plan.trial_days), unit: ' days' },
          line: `Your first ${m.plan.trial_days} days are to see if the WMT community is where you want to be. They start at your first check-in. After that, there’s an administrative fee of ${each(price)} to keep the platform and community running.` }
      : { word: 'NOT STARTED YET', line: 'Your membership starts the day you pay.' };
  }
  const due = price ? naira(price.amount_kobo) : 'payment';
  // FEE-WORDS (Muheez, 25 Dec): "your 10 days", from the group's own number.
  const tenDays = tenDaysWords(m.plan?.trial_days);
  switch (sub.status) {
    case 'active':
      // D-20: a renewal given more time is active with its period already over, until the new date.
      if (sub.current_period_end && Date.parse(sub.current_period_end) < now && sub.next_charge_at) {
        return { word: 'ACTIVE', line: `Your ${due} was due on ${longDate(sub.current_period_end)}. You have until ${longDate(sub.next_charge_at)} to pay.` };
      }
      return { word: 'ACTIVE', line: sub.current_period_end ? `Paid up to ${paidUpTo(sub.current_period_end)}.` : '' };
    case 'trialing': {
      const ends = sub.trial_ends_at;
      // MT-05: they were here before the group had a price. Nothing is charged unless they pay.
      if (sub.under_notice && ends) {
        return { word: 'FREE FOR NOW', line: `Free for you until ${longDate(ends)}. ${price ? `After that it is ${each(price)} to stay. ` : ''}You are never charged unless you choose to pay.` };
      }
      const after = price ? ` After that, there’s an administrative fee of ${each(price)} to keep the platform and community running.` : '';
      // NEWCOMERS (891000): the 10 days haven't started: never "13 days left". FEE-WORDS: the days in the big words.
      const from = waitingFrom(sub, now);
      if (from) {
        return { word: 'NOT STARTED YET', big: { value: String(m.plan?.trial_days ?? ''), unit: ' days' }, line: `${daysStart(from, m.plan?.trial_days)}.${after}` };
      }
      if (!ends) return { word: `YOUR ${tenDays.toUpperCase()}`, line: '' };
      const left = Math.max(1, Math.ceil((Date.parse(ends) - now) / DAY));
      return {
        word: `YOUR ${tenDays.toUpperCase()}`,
        big: left > 1 ? { value: String(left), unit: ' days left' } : { value: 'Last day', unit: '' },
        line: `Your ${tenDays} end on ${longDate(ends)}.${price ? ` If WMT is working for you, stay with us: the administrative fee is ${each(price)}, from that day.` : ''}`,
      };
    }
    case 'past_due':
    case 'blocked': {
      // PAY-WRONG: a card that was tried and refused is named, so it's clear what to change.
      const old = m.card && cardExpiry(m.card, now);
      const was = m.refused && m.card?.last4
        ? old ? `Your ${cardName(m.card)} has expired, so this month’s ${due} didn’t go through.` : `This month’s ${due} didn’t go through on your ${cardName(m.card)}.`
        : sub.current_period_end ? `Your next month of WMT started on ${longDate(sub.current_period_end)}.`
        : sub.trial_ends_at ? `Your ${tenDays} ended on ${longDate(sub.trial_ends_at)}. If WMT is working for you, stay with us.` : `Your ${due} is due.`;
      if (sub.refunded_kobo) {
        const back = `Your ${naira(sub.refunded_kobo)} was refunded.`;
        return sub.status === 'blocked' ? { word: 'OVERDUE', line: `${back} Ticking is paused until the ${due} fee is paid. Your history and your family stay as they are.` }
          : { word: 'PAYMENT DUE', line: `${back} To keep ticking, pay ${sub.grace_ends_at ? `by ${deadlineWords(sub.grace_ends_at, timeZone)}` : 'now'}.` };
      }
      const again = m.refused && !old && sub.next_charge_at && Date.parse(sub.next_charge_at) > now ? ` We’ll try the card again on ${longDate(sub.next_charge_at)}.` : '';
      if (sub.status === 'blocked') return { word: 'OVERDUE', line: `${was} Ticking is paused until the ${due} fee is paid. Your history and your family stay as they are.` };
      const pay = m.refused ? 'Pay' : !sub.current_period_end && sub.trial_ends_at ? `Pay the ${due} administrative fee` : `Pay ${due}`;
      return { word: 'PAYMENT DUE', line: `${was} ${pay} ${sub.grace_ends_at ? `by ${deadlineWords(sub.grace_ends_at, timeZone)}` : 'now'} to keep ticking.${again} Your history stays safe either way.` };
    }
    case 'paused':
      return { word: 'PAUSED', line: 'Your membership is paused.' };
    case 'cancelled': {
      const until = sub.current_period_end ?? sub.trial_ends_at;
      return { word: 'CANCELLED', line: until ? `Your access runs to ${accessTo(until, Boolean(sub.current_period_end), now)}. No more payments.` : 'No more payments.' };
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
export function firstPaymentTerms(price: Price, sub: Subscription | null, now = new Date(), waiting: string | null = null, trialDays?: number): string[] {
  const one = price.months === 1;
  const tenDays = trialDays ? `${trialDays} days` : 'free days';
  // `waiting`: before the first check-in, when their free days would end if they started today.
  const free = !sub && waiting ? waiting : sub?.status === 'trialing' && sub.trial_ends_at && Date.parse(sub.trial_ends_at) > now.getTime() ? sub.trial_ends_at : null;
  const bought = `${one ? 'month starts' : `${price.months} months start`} ${free ? `on ${longDate(free)}` : 'today'} and ${one ? 'runs' : 'run'} to ${longDate(lastPaidDay(free ? new Date(free) : now, price.months))}`;
  return [
    ...(free && !sub ? [`You don’t have to pay yet: your ${tenDays} start at your first check-in. If you pay now, you keep them.`] : free ? [`You don’t have to pay yet: your ${tenDays} run to ${longDate(free)}. If you pay now, you keep them, and your month starts when they end.`] : []),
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
