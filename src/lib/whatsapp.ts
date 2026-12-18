import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/** MT-07: a member's WhatsApp reminders. `open` is false until the platform switch whatsapp_messages is on. */
export type Whatsapp = { open: boolean; phone: string | null; status: 'off' | 'waiting' | 'on' };

export const whatsappKey = (userId: string) => ['whatsapp', userId] as const;

export function useWhatsapp(userId: string) {
  return useQuery({
    queryKey: whatsappKey(userId),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Whatsapp | null> => {
      const { data, error } = await supabase().rpc('my_whatsapp');
      if (error) throw error;
      return data as Whatsapp | null;
    },
  });
}

async function call(name: string, args?: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.code === 'PT429' ? 'too_many' : error.message);
  return data;
}

export const startWhatsapp = (phone: string) => call('whatsapp_start', { p_phone: phone, p_agree: true });
export const confirmWhatsapp = async (code: string) => (await call('whatsapp_confirm', { p_code: code })) === true;
export const turnOffWhatsapp = () => call('whatsapp_turn_off');

export function whatsappMessage(error: unknown): string {
  const why = error instanceof Error ? error.message : '';
  if (why === 'bad_phone') return "That doesn't look like a full number. Include the country code, like +234 803 123 4567.";
  if (why === 'too_many') return 'Too many codes for now. Try again later.';
  if (why === 'not_open') return "WhatsApp reminders aren't available right now.";
  return "That didn't go through. Check your connection and try again.";
}

/** "+234 ••• ••• 4567": enough to recognise it, on a screen someone else may see. */
export const maskPhone = (phone: string) => `${phone.slice(0, 4)} ••• ••• ${phone.slice(-4)}`;
