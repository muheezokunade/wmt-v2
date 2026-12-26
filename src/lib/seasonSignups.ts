import { useQuery } from '@tanstack/react-query';
import { csvCell } from './events';
import { APP_ORIGIN } from './mainAddress';
import { supabase } from './supabase';

/** ADMIN-SIGNUPS (Muheez's yes, 22 Dec): who signed up for the season on the Join page (database: admin_season_signups). */
export type SeasonSignup = {
  /** OWNER-ONLY (800000): the email and WhatsApp number come for the owner only. */
  id: string; season: string | null; first_name: string; email: string | null; whatsapp: string | null; focus: string[]; created_at: string;
  /** The member whose friend link brought them. */
  invited_by: string | null;
  /** The email they gave has an active membership here. */
  joined: boolean;
  /**
   * UNFINISHED-SIGN-UPS (990000): where they stopped, after an hour's grace; null with nothing to follow up (and never for
   * anyone deactivated or moved from the old app). Missing before 990000. signed_in rows may have no Join form, so no number.
   */
  stage?: SignupStage | null;
  /** They sent the Join form (a place saved). Missing before 892000. */
  placed?: boolean;
};
/** UNFINISHED-SIGN-UPS: what the list says, for everyone, when no first name is saved (never any part of an email). */
export const NO_NAME = 'No name yet';
export type SignupStage = 'saved' | 'signed_in' | 'welcome';
export const STAGE_WORDS: Record<SignupStage, string> = {
  saved: 'Place saved, never signed in',
  signed_in: 'Signed in, never joined',
  welcome: 'Joined, Welcome not finished',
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

export type SignupFilter = 'all' | 'unfinished' | 'joined';
/** By filter, then name, email or WhatsApp number (spaces and a leading 0 in the number don't matter). */
export function findSignups(rows: SeasonSignup[], filter: SignupFilter, query: string): SeasonSignup[] {
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, '').replace(/^0+/, '');
  return rows.filter((r) => (filter === 'all' || (filter === 'unfinished' ? Boolean(r.stage) : r.joined))
    && (!q || r.first_name.toLowerCase().includes(q) || (r.email ?? '').includes(q) || (digits.length >= 3 && (r.whatsapp ?? '').includes(digits))));
}

export function signupsCsv(rows: SeasonSignup[]): string {
  const head = ['First name', 'Email', 'WhatsApp', 'Wants to work on', 'Invited by', 'In WMT', 'Stopped at', 'Season', 'Signed up at'];
  const body = rows.map((r) => [r.first_name, r.email ?? '', r.whatsapp ?? '', r.focus.join(', '), r.invited_by ?? '', r.joined ? 'yes' : 'no',
    r.stage ? STAGE_WORDS[r.stage] : '', r.season ?? '', r.created_at]);
  return [head, ...body].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * UNFINISHED-SIGN-UPS (Reviewer, #830 11:12): each person's next step, always on the app's own address (the main one opened
 * the old app until it changed). A saved place goes to sign-in, where "Join WMT 2027" uses it; no place, to the Join form;
 * joined, to Welcome.
 */
export function nextStep(r: { stage: SignupStage; placed?: boolean; email: string | null }): { words: string; link: string } {
  if (r.stage === 'welcome') return { words: 'You’ve joined. Finish setting up here', link: `${APP_ORIGIN}/welcome` };
  if (r.stage === 'saved' || r.placed !== false) {
    return { words: `Your place is saved. Sign in with ${r.email ?? 'the email you gave'} to join`, link: `${APP_ORIGIN}/signin` };
  }
  return { words: 'You signed in but haven’t joined yet. Join here', link: `${APP_ORIGIN}/join/2027` };
}

/** The owner's short follow-up, the same in WhatsApp and email. No name saved: no name in it. */
export function followUpText(r: Pick<SeasonSignup, 'first_name' | 'email' | 'placed'> & { stage: SignupStage }): string {
  const { words, link } = nextStep(r);
  const hello = r.first_name && r.first_name !== NO_NAME ? `Assalaamu alaykum ${r.first_name}.` : 'Assalaamu alaykum.';
  return `${hello} This is WMT. ${words}: ${link}`;
}

/** wa.me wants the number in digits only, with the country code. */
export const whatsappLink = (number: string, text: string) => `https://wa.me/${number.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
export const emailLink = (email: string, text: string) =>
  `mailto:${email}?subject=${encodeURIComponent('Your WMT sign-up')}&body=${encodeURIComponent(text)}`;
