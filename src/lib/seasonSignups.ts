import { useQuery } from '@tanstack/react-query';
import { csvCell } from './events';
import { supabase } from './supabase';

/** ADMIN-SIGNUPS (Muheez's yes, 22 Dec): who signed up for the season on the Join page (database: admin_season_signups). */
export type SeasonSignup = {
  /** OWNER-ONLY (800000): the email and WhatsApp number come for the owner only. */
  id: string; season: string; first_name: string; email: string | null; whatsapp: string | null; focus: string[]; created_at: string;
  /** The member whose friend link brought them. */
  invited_by: string | null;
  /** The email they gave has an active membership here. */
  joined: boolean;
};
/** Only WMT itself takes season sign-ups (G-14), so only its admin menu shows the page. */
export const WMT_SLUG = 'wmt';
export const signupsKey = (spaceId: string) => ['admin-season-signups', spaceId] as const;

export function useSeasonSignups(spaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: signupsKey(spaceId),
    enabled,
    queryFn: async (): Promise<SeasonSignup[]> => {
      const { data, error } = await supabase().rpc('admin_season_signups', { p_space: spaceId });
      if (error) throw error;
      return (data ?? []) as SeasonSignup[];
    },
  });
}

export type SignupFilter = 'all' | 'waiting' | 'joined';
/** By filter, then name, email or WhatsApp number (spaces and a leading 0 in the number don't matter). */
export function findSignups(rows: SeasonSignup[], filter: SignupFilter, query: string): SeasonSignup[] {
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, '').replace(/^0+/, '');
  return rows.filter((r) => (filter === 'all' || r.joined === (filter === 'joined'))
    && (!q || r.first_name.toLowerCase().includes(q) || (r.email ?? '').includes(q) || (digits.length >= 3 && (r.whatsapp ?? '').includes(digits))));
}

export function signupsCsv(rows: SeasonSignup[]): string {
  const head = ['First name', 'Email', 'WhatsApp', 'Wants to work on', 'Invited by', 'In WMT', 'Season', 'Signed up at'];
  const body = rows.map((r) => [r.first_name, r.email ?? '', r.whatsapp ?? '', r.focus.join(', '), r.invited_by ?? '', r.joined ? 'yes' : 'no', r.season, r.created_at]);
  return [head, ...body].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
