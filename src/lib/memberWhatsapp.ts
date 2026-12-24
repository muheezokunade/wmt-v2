import { supabase } from './supabase';

/**
 * OWNER-ONLY (#830, 24 Dec): emails and WhatsApp numbers are the owner's. An admin can show one member's number at a time,
 * from their page. Each look goes in the log the owner reads, and an admin can look at 20 in 24 hours (database:
 * member_whatsapp, 800000).
 */
export type ShownNumber = { whatsapp: string | null; leftToday: number | null };
export const WHATSAPP_LOOKS_A_DAY = 20;

/** The samples (/dev) have no database: they set a made-up number here. */
let sample: ShownNumber | null = null;
export const setSampleNumber = (n: ShownNumber | null) => { sample = n; };

export async function showMemberWhatsapp(spaceId: string, userId: string): Promise<ShownNumber> {
  if (sample) return sample;
  const { data, error } = await supabase().rpc('member_whatsapp', { p_space: spaceId, p_user: userId });
  if (error) throw new Error(error.message);
  const row = (data ?? {}) as { whatsapp?: string | null; left_today?: number | null };
  return { whatsapp: row.whatsapp ?? null, leftToday: typeof row.left_today === 'number' ? row.left_today : null };
}

/** What a member's page says when the number can't be shown. */
export function whatsappMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : '';
  if (message.includes('whatsapp_limit')) return `You’ve seen ${WHATSAPP_LOOKS_A_DAY} numbers in the last 24 hours. The owner can see them all.`;
  if (message.includes('not_allowed')) return 'Only the owner and admins can see a member’s number.';
  return 'The number couldn’t be shown. Check your connection and try again.';
}
