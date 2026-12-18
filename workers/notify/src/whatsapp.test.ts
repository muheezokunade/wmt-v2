import { describe, expect, it, vi } from 'vitest';
import { meansStop, pretendProvider, replied, runWhatsapp, type WhatsappMessage } from './whatsapp';

const message = (id: string, phone = '+2348031234567'): WhatsappMessage => ({ id, phone, template: 'reminder', language: 'en', fields: ['Voice note due', 'Due at 9am.', 'https://app.wemovetomorrow.com/today'] });
const database = (due: WhatsappMessage[]) => vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>(async (name) => (name === 'claim_whatsapp' ? due : null));

describe('MT-07: WhatsApp reminders', () => {
  it('hands over each message once and reports them together', async () => {
    const rpc = database([message('a'), message('b')]);
    const { provider, given } = pretendProvider();
    expect(await runWhatsapp(rpc, provider)).toEqual({ claimed: 2, sent: 2, failed: 0, retry: 0 });
    expect(given.map((m) => m.id)).toEqual(['a', 'b']);
    expect(rpc.mock.calls).toEqual([['claim_whatsapp', { p_limit: 20 }], ['report_whatsapp', { p_reports: [
      { id: 'a', outcome: 'sent', provider_id: 'pretend-a' }, { id: 'b', outcome: 'sent', provider_id: 'pretend-b' }] }]]);
  });

  it('says what went wrong with each, and one failure doesn’t stop the rest', async () => {
    const rpc = database([message('busy'), message('refused'), message('none'), message('threw'), message('fine')]);
    const { provider } = pretendProvider((m) => {
      if (m.id === 'threw') throw new Error('Could not reach +234 803 123 4567');
      return m.id === 'fine' ? { ok: true, providerId: 'x' } : { ok: false, reason: m.id === 'busy' ? 'busy' : m.id === 'refused' ? 'refused' : 'no_account', detail: 'no' };
    });
    expect(await runWhatsapp(rpc, provider)).toEqual({ claimed: 5, sent: 1, failed: 2, retry: 2 });
    const reports = (rpc.mock.calls[1]![1] as { p_reports: Array<{ id: string; outcome: string; error?: string }> }).p_reports;
    expect(reports.map((r) => [r.id, r.outcome])).toEqual([['busy', 'retry'], ['refused', 'failed'], ['none', 'no_account'], ['threw', 'retry'], ['fine', 'sent']]);
    expect(reports[3]!.error, 'a number never reaches a log').toBe('Could not reach [number]');
  });

  it('does nothing when the database has nothing, which is always the case while it’s off', async () => {
    const rpc = database([]);
    const { provider, given } = pretendProvider();
    await runWhatsapp(rpc, provider);
    expect(given).toEqual([]);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('takes STOP as people type it, and nothing else', async () => {
    for (const text of ['STOP', 'stop', ' Stop. ', 'Unsubscribe', 'stop all!']) expect(meansStop(text), text).toBe(true);
    for (const text of ["don't stop", 'I stopped at page 4', '', 'ok']) expect(meansStop(text), text).toBe(false);
    const rpc = database([]);
    expect(await replied(rpc, '2348031234567', 'Stop')).toBe('stopped');
    expect(rpc).toHaveBeenCalledWith('whatsapp_stop', { p_phone: '+2348031234567' });
    expect(await replied(rpc, '2348031234567', 'Thank you')).toBe('ignored');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
