/**
 * MT-07: reminders on WhatsApp. WMT has no WhatsApp Business account, so the only provider is the pretend one, and
 * nothing starts this: no schedule and no route calls runWhatsapp. docs/runbooks/whatsapp.md says what a real one needs.
 * The database decides who gets what (claim_whatsapp); it hands over nothing while whatsapp_messages is off.
 */
export type WhatsappMessage = { id: string; phone: string; template: string; language: string; fields: string[] };

export type WhatsappResult =
  | { ok: true; providerId: string }
  /** 'busy': worth another try. 'refused': it never will be. 'no_account': that number isn't on WhatsApp. */
  | { ok: false; reason: 'busy' | 'refused' | 'no_account'; detail: string };

export interface WhatsappProvider {
  name: string;
  send(message: WhatsappMessage): Promise<WhatsappResult>;
}

export type Rpc = (name: string, args: Record<string, unknown>) => Promise<unknown>;
type Report = { id: string; outcome: 'sent' | 'retry' | 'failed' | 'no_account'; provider_id?: string; error?: string };

/** Keeps what it was given and sends nothing. `answer` sets what it says back. */
export function pretendProvider(answer: (message: WhatsappMessage) => WhatsappResult = (m) => ({ ok: true, providerId: `pretend-${m.id}` })) {
  const given: WhatsappMessage[] = [];
  const provider: WhatsappProvider = { name: 'pretend', send: async (message) => { given.push(message); return answer(message); } };
  return { provider, given };
}

/** A phone number never goes into an error we keep or log. */
const clean = (text: string) => text.replace(/\+?\d[\d\s().-]{6,}\d/g, '[number]').slice(0, 200);

/** One run: claim what's due, hand each to the provider, report them all in one call. */
export async function runWhatsapp(rpc: Rpc, provider: WhatsappProvider, limit = 20): Promise<{ claimed: number; sent: number; failed: number; retry: number }> {
  const due = ((await rpc('claim_whatsapp', { p_limit: limit })) ?? []) as WhatsappMessage[];
  const reports: Report[] = [];
  for (const message of due) {
    let result: WhatsappResult;
    try {
      result = await provider.send(message);
    } catch (error) {
      // The provider may have taken it before the connection failed. A code or a reminder twice is a small harm; three is the most.
      result = { ok: false, reason: 'busy', detail: error instanceof Error ? error.message : 'send failed' };
    }
    reports.push(result.ok ? { id: message.id, outcome: 'sent', provider_id: result.providerId }
      : { id: message.id, outcome: result.reason === 'busy' ? 'retry' : result.reason === 'refused' ? 'failed' : 'no_account', error: clean(result.detail) });
  }
  if (reports.length) await rpc('report_whatsapp', { p_reports: reports });
  const count = (...outcomes: Report['outcome'][]) => reports.filter((r) => outcomes.includes(r.outcome)).length;
  return { claimed: due.length, sent: count('sent'), failed: count('failed', 'no_account'), retry: count('retry') };
}

/** A reply that means "stop": the word alone, in any case, with or without a full stop. "Don't stop" isn't one. */
export const meansStop = (text: string): boolean => /^\W*(stop|stop all|unsubscribe|cancel|end|quit)\W*$/i.test(text);

/** A member's reply, once a provider's signed webhook has been checked. Only a stop is acted on; nothing is kept. */
export async function replied(rpc: Rpc, from: string, text: string): Promise<'stopped' | 'ignored'> {
  if (!meansStop(text)) return 'ignored';
  await rpc('whatsapp_stop', { p_phone: from.startsWith('+') ? from : `+${from}` });
  return 'stopped';
}
