import { clockLabel } from '../../../src/lib/clock';

/**
 * PAYMENT-EMAIL: the email after a membership payment (docs/engineering/payment-email.md). The database works out every date and
 * amount (private.payment_email_facts, by the Membership page's own rules); this only words them. Muheez has approved the look and
 * the words: the lines marked NEW are ours, for cases his picture doesn't show.
 */
type Card = { brand: string | null; last4: string | null };
export type PaymentFacts = {
  id: string; email: string; name: string | null;
  amount_kobo: number; currency: string; months: number;
  /** Days are "2027-01-31", already in the member's own time zone. */
  paid_on: string; channel: string | null; by_hand: boolean; card: Card | null; from: string; to: string; paid_up_to: string;
  /** Paid before the first check-in: how many free days start with it. */
  free_days_waiting: number | null;
  next?: { on: string; at: string | null; amount_kobo: number; currency: string; months: number; new_plan: boolean; days: number; card: Card | null };
  /** Cancelled: the last day they have. There's no next payment. */
  ends_on?: string;
};
export type PaymentEmail = { subject: string; html: string; text: string };

const SIGN: Record<string, string> = { NGN: '₦', USD: '$', GBP: '£', EUR: '€' };
/** "₦5,000", as Membership (naira) and the notices (private.money_text). */
export function money(kobo: number, currency = 'NGN'): string {
  const places = kobo % 100 ? 2 : 0;
  return (SIGN[currency] ?? `${currency} `) + (kobo / 100).toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places });
}

const show = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`)).replace(',', '');
const year = (day: string) => day.slice(0, 4);
/** "31 January", with its year only when it could be read as the wrong one: next year, and most of a year away. */
const far = (day: string, paid: string) => year(day) !== year(paid) && Date.parse(day) - Date.parse(paid) > 300 * 86_400_000;
const short = (day: string, paid: string) => show(day, { day: 'numeric', month: 'long', ...(far(day, paid) ? { year: 'numeric' } : {}) });
const weekday = (day: string, paid: string) => `${show(day, { weekday: 'long' })} ${short(day, paid)}`;

/** "1 to 31 January 2027", "1 January to 31 March", "3 December 2026 to 2 January 2027". */
export function covers(from: string, to: string, paid: string): string {
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))} to ${show(to, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  if (year(from) === year(to)) return `${show(from, { day: 'numeric', month: 'long' })} to ${short(to, paid)}`;
  return `${show(from, { day: 'numeric', month: 'long', year: 'numeric' })} to ${show(to, { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

const CHANNEL: Record<string, string> = {
  card: 'Card', bank_transfer: 'Bank transfer', ussd: 'USSD', bank: 'Bank account', mobile_money: 'Mobile money', qr: 'QR code',
};
/** "Visa ending 4242", as cardName in the app. */
const cardName = (card: Card) => (card.last4 ? `${card.brand ? card.brand[0]!.toUpperCase() + card.brand.slice(1) : 'Card'} ending ${card.last4}` : 'card');
const monthsOf = (n: number) => `${n} month${n === 1 ? '' : 's'}`;

/** The words, before they go into HTML or plain text. */
export function paymentWords(p: PaymentFacts) {
  // NEW: "Recorded by our team", for one the owner marked paid. It has no channel, and we don't know how the money came.
  const how = p.by_hand ? 'Recorded by our team' : p.card?.last4 ? cardName(p.card) : (p.channel && CHANNEL[p.channel]) || null;
  const rows: [string, string][] = [
    ['Paid on', show(p.paid_on, { day: 'numeric', month: 'long', year: 'numeric' })],
    // A way of paying we have no word for isn't said, as on its receipt in the app.
    ...(how ? [['Paid with', how] as [string, string]] : []),
    ['Covers', covers(p.from, p.to, p.paid_on)],
  ];
  const n = p.next;
  const box = n
    ? {
        label: 'Your next payment',
        // NEW: the hour, for a month that ends at the group's lock, as Membership says it.
        day: weekday(n.on, p.paid_on) + (n.at ? `, ${clockLabel(n.at)}` : ''),
        amount: money(n.amount_kobo, n.currency),
        // NEW: the first sentence, when a longer plan they chose starts with it.
        body: (n.new_plan ? `This one is for ${monthsOf(n.months)}, the plan you chose. ` : '') + (n.card
          ? `There’s nothing to do. We’ll charge your ${cardName(n.card)} that day. You can change your card or cancel any time in Membership.`
          : `You pay this one yourself in Membership. You’ll have ${n.days} day${n.days === 1 ? '' : 's'} to do it, so nothing stops on the day.`),
      }
    // NEW: a membership they've cancelled.
    : { label: 'Your membership ends', day: weekday(p.ends_on ?? p.paid_up_to, p.paid_on), amount: null, body: 'You keep your access until then. There are no more payments.' };
  const name = p.name?.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
  return {
    subject: `You’re paid up to ${short(p.paid_up_to, p.paid_on)}`,
    hello: `Assalamu alaykum${name ? ` ${name}` : ''}`,
    title: 'Your payment is in',
    bought: `${monthsOf(p.months)} of WMT`,
    amount: money(p.amount_kobo, p.currency),
    rows,
    // NEW: paid before the first check-in.
    moves: p.free_days_waiting ? `Your ${p.free_days_waiting} days start at your first check-in, so these dates can move later.` : null,
    box,
    button: 'See my membership',
    thanks: 'Jazaakumullahu khayran. Your fee keeps the platform and community running.',
    wrong: 'Something not right? Reply to this email and we’ll fix it.',
    foot: 'We Move Tomorrow · One day. One goal. One another.',
  };
}

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// A day never leaves its month on a narrow phone.
const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December';
const together = (text: string) => esc(text).replace(new RegExp(`(\\d{1,2}) (${MONTH})`, 'g'), '$1&nbsp;$2').replace(/ is in$/, ' is&nbsp;in');
const TABLE = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
// Gmail's dark mode on an iPhone turns light words dark, even over a picture. Inside these two they stay light, whichever way it turns
// them; and it never turns a gradient, so the purple under the picture is one.
const stay = (inner: string) => `<div class="stay-a"><div class="stay-b">${inner}</div></div>`;

export function paymentEmail(p: PaymentFacts, origin: string, pictures = `${origin.replace(/\/$/, '')}/email`): PaymentEmail {
  const w = paymentWords(p);
  const site = esc(origin.replace(/\/$/, ''));
  const from = esc(pictures);
  const row = ([label, value]: [string, string]) =>
    `<tr><td valign="top" style="font-size:15px;line-height:22px;color:#5c5e62;padding:12px 12px 0 0;white-space:nowrap;">${esc(label)}</td><td align="right" valign="top" style="font-size:15px;line-height:22px;padding-top:12px;">${together(value)}</td></tr>`;
  // The day stays on one line at 360 px, so its size grows with the screen (.day, .sum). A long one ("Wednesday 10 February") has no
  // room beside the amount, so the amount moves up, beside the words above it.
  const label = `<div style="font-size:14px;line-height:20px;color:#6b5320;font-weight:600;">${esc(w.box.label)}</div>`;
  const day = `<div class="day" style="font-size:17px;line-height:30px;font-weight:700;">${together(w.box.day).replace(' ', '&nbsp;')}</div>`;
  const beside = (words: string) => (w.box.amount
    ? `${TABLE}><tr><td valign="top">${words}</td><td class="sum" align="right" valign="top" style="font-size:17px;line-height:${words === day ? 30 : 20}px;font-weight:700;padding-left:8px;white-space:nowrap;">${esc(w.box.amount)}</td></tr></table>` : words);
  const next = w.box.day.length > 17 ? beside(label) + day : label + beside(day);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><meta name="format-detection" content="telephone=no, date=no, address=no, email=no"><title>${esc(w.subject)}</title><style>
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important;font:inherit!important}
u + .body .stay-a{background:#000;mix-blend-mode:screen}
u + .body .stay-b{background:#000;mix-blend-mode:difference}
@media (max-width:340px){.day,.sum{font-size:15px!important}}
@media (min-width:385px){.day,.sum{font-size:19px!important}}
@media (min-width:504px){.day{font-size:22px!important}}
</style></head>
<body class="body" style="margin:0;padding:0;background:#fff8ec;color:#171a20;font-family:Manrope,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
${TABLE} bgcolor="#fff8ec" style="background:#fff8ec;"><tr><td align="center" style="padding:16px 12px 28px;">
${TABLE} style="max-width:480px;">
<tr><td bgcolor="#2b1c4d" style="background-color:#2b1c4d;background-image:linear-gradient(#2b1c4d,#2b1c4d);border-radius:22px 22px 0 0;"><div style="background:url(${from}/payment-sky.jpg) center bottom/cover;border-radius:22px 22px 0 0;padding:24px 24px 150px;">
<img src="${from}/payment-logo.png" height="40" alt="We Move Tomorrow" style="display:block;border:0;height:40px;color:#ff9a3d;font-size:15px;line-height:40px;font-weight:600;">
<div style="padding-top:28px;">${stay(`<div style="font-size:15px;line-height:22px;color:#ffdc95;font-weight:600;">${esc(w.hello)}</div>
<div style="font-size:30px;line-height:37px;font-weight:700;color:#ffffff;padding-top:4px;">${together(w.title)}</div><div style="font-size:18px;line-height:26px;font-weight:600;color:#ffffff;padding-top:4px;">${together(w.subject)}</div>`)}</div></div></td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:0 0 22px 22px;padding:24px;">
${TABLE}>
<tr><td style="font-size:16px;line-height:24px;font-weight:600;white-space:nowrap;">${esc(w.bought)}</td><td align="right" style="font-size:20px;line-height:24px;font-weight:700;">${esc(w.amount)}</td></tr>
${w.rows.map(row).join('')}</table>
${w.moves ? `<div style="font-size:15px;line-height:22px;color:#5c5e62;padding-top:12px;">${esc(w.moves)}</div>` : ''}${TABLE} style="margin-top:24px;"><tr><td bgcolor="#fff1d3" style="background:#fff1d3;border-radius:18px;padding:18px 16px;">
${next}
<div style="font-size:15px;line-height:22px;color:#3d4146;padding-top:6px;">${esc(w.box.body)}</div></td></tr></table>
${TABLE} style="margin-top:20px;"><tr><td align="center" bgcolor="#171a20" style="background:#171a20;border-radius:18px;"><a href="${site}/you/membership" style="display:block;padding:15px;font-size:16px;line-height:22px;font-weight:700;color:#ffffff;text-decoration:none;">${esc(w.button)}</a></td></tr></table>
<div style="font-size:15px;line-height:23px;color:#3d4146;padding-top:22px;">${esc(w.thanks)}</div></td></tr>
<tr><td style="font-size:13px;line-height:20px;color:#5c5e62;padding:18px 12px 0;">${esc(w.wrong)}<br>${esc(w.foot)}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    w.hello, '', `${w.title}. ${w.subject}.`, '',
    `${w.bought}: ${w.amount}`, ...w.rows.map(([label, value]) => `${label}: ${value}`), ...(w.moves ? ['', w.moves] : []), '',
    `${w.box.label}: ${w.box.day}${w.box.amount ? `, ${w.box.amount}` : ''}`, w.box.body, '',
    `${w.button}: ${origin.replace(/\/$/, '')}/you/membership`, '', w.thanks, '', w.wrong, w.foot, '',
  ].join('\n');
  return { subject: w.subject, html, text };
}
