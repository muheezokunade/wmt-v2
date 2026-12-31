// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PAYMENT_EMAIL_REQUESTS, paymentEmails, runPaymentEmails, type PaymentEmailEnv } from './paymentEmail';
import { covers, paymentEmail, paymentWords, type PaymentFacts } from './paymentEmailWords';

// Everyone here is made up.
const ORIGIN = 'https://app.example.test';
const ENV: PaymentEmailEnv = {
  SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', APP_ORIGIN: ORIGIN, PAYMENT_EMAIL_SEND: 'true', BREVO_API_KEY: 'made-up-key',
  PAYMENT_EMAIL_FROM: 'hello@mail.example.test', PAYMENT_EMAIL_REPLY_TO: 'help@example.test',
};
const VISA = { brand: 'visa', last4: '4242' };
const CARD: PaymentFacts = {
  id: 'e1', email: 'maryam@example.test', name: 'Maryam', amount_kobo: 500000, currency: 'NGN', months: 1, paid_on: '2027-01-01', channel: 'card', by_hand: false, card: VISA,
  from: '2027-01-01', to: '2027-01-31', paid_up_to: '2027-01-31', free_days_waiting: null,
  next: { on: '2027-02-01', at: null, amount_kobo: 500000, currency: 'NGN', months: 1, new_plan: false, days: 5, card: VISA },
};
const THREE: PaymentFacts = {
  ...CARD, amount_kobo: 1350000, months: 3, channel: 'bank_transfer', card: null, to: '2027-03-31', paid_up_to: '2027-03-31',
  next: { ...CARD.next!, on: '2027-04-01', amount_kobo: 1350000, months: 3, card: null },
};

describe('the words Muheez approved (docs/design/payment-email)', () => {
  it('paid by a saved card, for a month', () => {
    expect(paymentEmail(CARD, ORIGIN).text).toBe(`Assalamu alaykum Maryam

Your payment is in. You’re paid up to 31 January.

1 month of WMT: ₦5,000
Paid on: Friday 1 January 2027
Paid with: Visa ending 4242
Covers: 1 to 31 January 2027

Your next payment: Monday 1 February, ₦5,000
There’s nothing to do. We’ll charge your Visa ending 4242 that day. You can change your card or cancel any time in Membership.

See my membership: https://app.example.test/you/membership

Jazaakumullahu khayran. Your fee keeps the platform and community running.

Something not right? Reply to this email and we’ll fix it.
We Move Tomorrow · One day. One goal. One another.
`);
  });
  it('paid by transfer, for 3 months', () => {
    const w = paymentWords(THREE);
    expect([w.subject, w.bought, w.amount, ...w.rows.slice(1).flat(), w.box.day, w.box.amount]).toEqual(
      ['You’re paid up to 31 March', '3 months of WMT', '₦13,500', 'Paid with', 'Bank transfer', 'Covers', '1 January to 31 March', 'Thursday 1 April', '₦13,500']);
    expect(w.box.body).toBe('You pay this one yourself in Membership. You’ll have 5 days to do it, so nothing stops on the day.');
  });
});

describe('the cases the picture doesn’t show', () => {
  it('in the free days: the month after them, and the hour it’s due, as Membership says', () => {
    const w = paymentWords({ ...CARD, paid_on: '2027-01-03', from: '2027-01-11', to: '2027-02-10', paid_up_to: '2027-02-10', next: { ...CARD.next!, on: '2027-02-10', at: '23:00' } });
    expect([w.subject, w.rows[2]![1], w.box.day]).toEqual(['You’re paid up to 10 February', '11 January to 10 February', 'Wednesday 10 February, 11pm']);
  });
  it('a longer plan starting next', () => {
    const w = paymentWords({ ...CARD, next: { ...CARD.next!, amount_kobo: 1350000, months: 3, new_plan: true } });
    expect([w.amount, w.box.amount]).toEqual(['₦5,000', '₦13,500']);
    expect(w.box.body).toMatch(/^This one is for 3 months, the plan you chose\. There’s nothing to do\./);
  });
  it('a membership that’s ending: the day, and no next payment', () => {
    const mail = paymentEmail({ ...CARD, next: undefined, ends_on: '2027-01-31' }, ORIGIN);
    expect(mail.text).toContain('Your membership ends: Sunday 31 January\nYou keep your access until then. There are no more payments.');
    expect(mail.text + mail.html).not.toMatch(/next payment|charge your/);
  });
  it('paid before the first check-in', () => {
    expect(paymentWords({ ...CARD, free_days_waiting: 10 }).moves).toBe('Your 10 days start at your first check-in, so these dates can move later.');
  });
  it('recorded by hand today, for 3 months: how, the last day, and the next payment at the plan’s own amount', () => {
    const text = paymentEmail({ ...THREE, paid_on: '2026-12-31', channel: 'other', by_hand: true }, ORIGIN).text;
    for (const line of ['You’re paid up to 31 March.', '3 months of WMT: ₦13,500', 'Paid on: Thursday 31 December 2026', 'Paid with: Recorded by our team',
      'Covers: 1 January to 31 March', 'Your next payment: Thursday 1 April, ₦13,500', 'You pay this one yourself in Membership.']) expect(text).toContain(line);
    expect(text).not.toMatch(/null|undefined|card/i);
    // Whatever way the database gives it: never a card, and never nothing.
    for (const channel of [null, 'other', 'card']) expect(paymentWords({ ...THREE, channel, by_hand: true, card: VISA }).rows[1]).toEqual(['Paid with', 'Recorded by our team']);
  });
  it('a way of paying we have no word for isn’t said', () => {
    for (const channel of [null, 'other']) expect(paymentWords({ ...CARD, channel, card: null }).rows.map(([k]) => k)).toEqual(['Paid on', 'Covers']);
  });
  it('says the year for a day most of a year away', () => {
    const w = paymentWords({ ...CARD, months: 12, paid_on: '2027-01-31', from: '2027-01-31', to: '2028-01-30', paid_up_to: '2028-01-30', next: { ...CARD.next!, on: '2028-01-31' } });
    expect([w.subject, w.rows[2]![1], w.box.day]).toEqual(['You’re paid up to 30 January 2028', '31 January 2027 to 30 January 2028', 'Monday 31 January 2028']);
    expect(covers('2026-12-31', '2027-01-30', '2026-12-31')).toBe('31 December 2026 to 30 January 2027');
    expect(covers('2027-02-01', '2027-02-28', '2027-02-01')).toBe('1 to 28 February 2027');
  });
  it('no name, 1 day to pay, and a group with its own number of days', () => {
    const w = paymentWords({ ...THREE, name: ' ', next: { ...THREE.next!, days: 1 } });
    expect(w.hello).toBe('Assalamu alaykum');
    expect(w.box.body).toContain('You’ll have 1 day to do it');
    expect(paymentWords({ ...THREE, next: { ...THREE.next!, days: 7 } }).box.body).toContain('7 days');
  });
});

describe('the HTML', () => {
  it('escapes a name, a card and anything else that isn’t ours', () => {
    const mail = paymentEmail({ ...CARD, name: '<img src=x onerror="alert(1)">\r\nBcc: a&b\'s', card: { brand: '<b>visa', last4: '4242' } }, ORIGIN);
    expect(mail.html).toContain('Assalamu alaykum &lt;img src=x onerror=&quot;alert(1)&quot;&gt; Bcc: a&amp;b&#39;s');
    expect(mail.html).not.toMatch(/<img src=x|<b>/);
    expect(mail.subject).toBe('You’re paid up to 31 January');
  });
  it('takes its pictures and its button from our own address, with words for when pictures are blocked', () => {
    const { html } = paymentEmail(CARD, `${ORIGIN}/`);
    const links = [...html.matchAll(/https?:\/\/[^\s"')]+/g)].map((m) => m[0]);
    expect(new Set(links)).toEqual(new Set([`${ORIGIN}/email/payment-sky.jpg`, `${ORIGIN}/email/payment-logo.png`, `${ORIGIN}/you/membership`]));
    expect(html).toContain('alt="We Move Tomorrow"');
    expect(html).toContain('bgcolor="#2b1c4d"');
    expect(html).toContain('background-image:linear-gradient(#2b1c4d,#2b1c4d)');   // Gmail's dark mode leaves this one alone
  });
  it('says everything the plain one says', () => {
    const mail = paymentEmail(THREE, ORIGIN);
    const w = paymentWords(THREE);
    for (const words of [w.hello, w.title, w.subject, w.bought, w.amount, ...w.rows.flat(), w.box.label, w.box.day, w.box.body, w.button, w.thanks, w.wrong, w.foot]) {
      expect(mail.html.replace(/&nbsp;/g, ' ')).toContain(words);
      expect(mail.text).toContain(words);
    }
  });
});

describe('sending', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** A stand-in for the database and Brevo. */
  function net(due: PaymentFacts[], brevo: () => Response | Promise<Response>, claim: () => Response = () => Response.json(due)) {
    const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: { headers: Record<string, string>; body: string }) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      if (url.endsWith('/claim_payment_emails')) return claim();
      if (url.endsWith('/report_payment_email')) return new Response(null, { status: 204 });
      return brevo();
    }));
    return { calls, to: (end: string) => calls.filter((c) => c.url.endsWith(end)) };
  }
  const TWO = [CARD, { ...THREE, id: 'e2', email: 'other@example.test' }];

  it.each([
    ['the setting is off', { PAYMENT_EMAIL_SEND: undefined }], ['the setting is anything else', { PAYMENT_EMAIL_SEND: '1' }],
    ['there’s no key', { BREVO_API_KEY: '' }], ['it’s staging, with no one address', { SENTRY_ENVIRONMENT: 'staging' }], ['there’s no address to send from', { PAYMENT_EMAIL_FROM: 'nobody' }],
  ])('asks for nothing and sends nothing when %s', async (_, off) => {
    const n = net([CARD], () => Response.json({}));
    expect(await runPaymentEmails({ ...ENV, ...off })).toEqual({ mode: 'off', claimed: 0, sent: 0, later: 0, unsure: 0 });
    expect(n.calls).toEqual([]);
  });

  it('on staging, asks only for the one address', async () => {
    const n = net([], () => Response.json({}));
    await runPaymentEmails({ ...ENV, SENTRY_ENVIRONMENT: 'staging', PAYMENT_EMAIL_ONLY: 'only@example.test' });
    expect(n.calls.map((c) => c.body)).toEqual([{ p_limit: 2, p_daily: 100, p_only: 'only@example.test' }]);
  });

  it('sends each once through Brevo, and reports it', async () => {
    const n = net(TWO, () => Response.json({ messageId: '<m>' }, { status: 201 }));
    expect(await runPaymentEmails(ENV)).toEqual({ mode: 'on', claimed: 2, sent: 2, later: 0, unsure: 0 });
    const [first] = n.to('api.brevo.com/v3/smtp/email');
    expect(first!.headers['api-key']).toBe('made-up-key');
    expect(first!.body).toMatchObject({
      sender: { name: 'We Move Tomorrow', email: 'hello@mail.example.test' }, replyTo: { email: 'help@example.test' }, to: [{ email: 'maryam@example.test' }],
      subject: 'You’re paid up to 31 January', headers: { IdempotencyKey: 'e1' },
    });
    expect(first!.body.htmlContent).toContain('Your payment is&nbsp;in');
    expect(first!.body.textContent).toContain('Your payment is in');
    expect(n.to('/report_payment_email').map((c) => c.body)).toEqual([{ p_id: 'e1', p_result: 'sent', p_code: null }, { p_id: 'e2', p_result: 'sent', p_code: null }]);
    expect(n.calls.length).toBeLessThanOrEqual(PAYMENT_EMAIL_REQUESTS);
  });

  it.each([
    [400, { code: 'invalid_parameter' }, 'refused', 'invalid_parameter'], [500, null, 'refused', 'HTTP_500'],
    [401, { code: 'unauthorized' }, 'hold', 'unauthorized'], [429, null, 'hold', 'HTTP_429'], [400, { code: 'not_enough_credits' }, 'hold', 'not_enough_credits'],
    [400, { code: 'maryam@example.test' }, 'refused', 'HTTP_400'],
  ])('Brevo says %i %j: %s', async (status, body, result, code) => {
    const n = net([CARD], () => Response.json(body, { status }));
    await runPaymentEmails(ENV);
    expect(n.to('/report_payment_email')[0]!.body).toEqual({ p_id: 'e1', p_result: result, p_code: code });
  });

  it('once Brevo refuses the key, the others go back without being tried', async () => {
    const n = net(TWO, () => Response.json({ code: 'unauthorized' }, { status: 401 }));
    expect(await runPaymentEmails(ENV)).toMatchObject({ sent: 0, later: 2 });
    expect(n.to('/v3/smtp/email')).toHaveLength(1);
    expect(n.to('/report_payment_email').map((c) => c.body.p_result)).toEqual(['hold', 'hold']);
  });

  it('no answer from Brevo: unsure, so it’s never sent again', async () => {
    const n = net([CARD], () => { throw new Error('timeout for maryam@example.test'); });
    expect(await runPaymentEmails(ENV)).toMatchObject({ unsure: 1 });
    expect(n.to('/report_payment_email')[0]!.body).toEqual({ p_id: 'e1', p_result: 'unsure', p_code: 'no_answer' });
  });

  it('the day’s limit is a setting; one that isn’t a number is 100, never none', async () => {
    for (const [set, asked] of [['40', 40], ['0', 0], ['', 100], ['lots', 100], ['-1', 100]] as const) {
      const n = net([], () => Response.json({}));
      await runPaymentEmails({ ...ENV, PAYMENT_EMAIL_DAILY: set });
      expect(n.calls[0]!.body.p_daily).toBe(asked);
    }
  });

  it('logs counts only, whatever happens', async () => {
    const said: string[] = [];
    const log = { log: (x: string) => said.push(x), error: (x: string) => said.push(x) };
    vi.spyOn(console, 'error').mockImplementation((x: string) => { said.push(x); });
    net(TWO, () => Response.json({ code: 'invalid_parameter', message: 'maryam@example.test is not valid' }, { status: 400 }));
    await paymentEmails(ENV, log);
    net([], () => Response.json({}), () => Response.json({ message: 'maryam@example.test' }, { status: 500 }));
    await paymentEmails(ENV, log);
    await paymentEmails({ ...ENV, PAYMENT_EMAIL_SEND: 'false' }, log);   // off: silence
    await paymentEmails({ ...ENV, BREVO_API_KEY: undefined }, log);
    expect(said).toEqual(['notify payment email: 2 claimed, 0 sent, 2 for later, 0 unsure', 'notify payment email: claim_payment_emails failed: HTTP 500',
      'notify payment email: off, a setting is missing']);
    vi.restoreAllMocks();
  });
});
