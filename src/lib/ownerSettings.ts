import { useQuery } from '@tanstack/react-query';
import { LOCK_TIMES } from './createSpace';
import { naira } from './membership';
import { supabase } from './supabase';

/** MT-02: the owner's settings for their Space (/admin/space). Behind the flag `owner_settings`, off. Owner only, and the database checks. */
export type SpaceSettings = {
  daily_standard_pct: number; lock_time: string;
  miss_reflection_note: boolean; miss_buddy_note: boolean; miss_pledge_kobo: number | null; leave_credits_per_month: number;
  slept_off: boolean; miss_notes_whatsapp: boolean; module_quran: boolean; module_courses: boolean; module_money: boolean;
  membership_fee_kobo: number; trial_days: number;
  /** AUD2-07c: returned and saved by the database; the page doesn't show them yet. */
  default_time_zone?: string; use_member_time_zone?: boolean; quiet_start?: string; quiet_end?: string;
  salah_built_in?: boolean; module_community?: boolean; module_seasons?: boolean; module_shop?: boolean; module_certificates?: boolean;
};
export type SpaceInvite = { id: string; code: string; role: string; use_count: number; max_uses: number | null; expires_at: string | null; created_at: string };
export type SpaceChange = { id: string; at: string; by: string | null; action: string; changed: Record<string, { from: unknown; to: unknown }> | null };
export type OwnerSettings = {
  name: string; slug: string;
  /** allowed: can charge its members. waiting: has asked for a price. off: free. */
  charging: 'allowed' | 'waiting' | 'off';
  asked_fee_kobo: number | null; asked_trial_days: number | null;
  /** Only a Space with a price may ask for a donation after a missed day (Muheez, 17 Dec). */
  takes_donations: boolean;
  settings: SpaceSettings; invites: SpaceInvite[]; changes: SpaceChange[];
};
export type SettingsDraft = SpaceSettings & { name: string };

export const ownerSettingsKey = (space: string) => ['owner-settings', space] as const;
export const ownerSettingsFlagKey = (space: string) => ['owner-settings-open', space] as const;

export function useOwnerSettingsOpen(space: string, isOwner: boolean) {
  return useQuery({
    queryKey: ownerSettingsFlagKey(space), enabled: isOwner, staleTime: Infinity,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase().rpc('feature_enabled', { p_key: 'owner_settings', p_space: space });
      if (error) throw error;
      return data === true;
    },
  });
}

async function call(name: string, args: Record<string, unknown>): Promise<OwnerSettings> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw error;
  return data as OwnerSettings;
}
export function useOwnerSettings(space: string, enabled: boolean) {
  return useQuery({ queryKey: ownerSettingsKey(space), enabled, queryFn: () => call('owner_settings', { p_space: space }) });
}
export const saveOwnerSettings = (space: string, changes: Partial<SettingsDraft>) => call('save_owner_settings', { p_space: space, p_changes: changes });
export const makeInvite = (space: string, uses: number, days: number) => call('make_space_invite', { p_space: space, p_uses: uses, p_days: days });
export const stopInvite = (space: string, invite: string) => call('stop_space_invite', { p_space: space, p_invite: invite });

/** What the page starts from. A price that's waiting shows as asked, not as the ₦0 members pay meanwhile. */
export function draftOf(o: OwnerSettings): SettingsDraft {
  return { ...o.settings, name: o.name, membership_fee_kobo: o.asked_fee_kobo ?? o.settings.membership_fee_kobo, trial_days: o.asked_trial_days ?? o.settings.trial_days };
}
/** Only what's different, so two open pages can't undo each other's work. */
export function changesBetween(was: SettingsDraft, now: SettingsDraft): Partial<SettingsDraft> {
  return Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== was[k as keyof SettingsDraft])) as Partial<SettingsDraft>;
}

const MESSAGES: Record<string, string> = {
  feature_paused: 'Settings are closed at the moment. Nothing was saved.',
  not_allowed: 'Only the owner can change these, after their second sign-in step. Nothing was saved.',
  closing_now: 'Someone’s day would close at once, or a day that just closed would open again. Change the closing time a few hours from now. Nothing was saved.',
  donations_off: 'A free group can’t ask for donations. Nothing was saved.',
  bad_name: 'The name has to be 3 to 60 letters. Nothing was saved.',
  name_taken: 'That name is too close to We Move Tomorrow’s. Nothing was saved.',
  bad_price: 'The price has to be ₦100 or more. Nothing was saved.',
};
export function ownerSettingsMessage(error: unknown): string {
  const text = typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
  const key = Object.keys(MESSAGES).find((k) => text.includes(k));
  return key ? MESSAGES[key]! : 'That didn’t save. Check your connection and try again.';
}

const clock = (t: string) => LOCK_TIMES.find(([x]) => x === t.slice(0, 5))?.[1] ?? t.slice(0, 5);
/** Every setting that can be saved has its words, so the list is never shorter than the count on the button (the type checks it). */
const SETTING_WORDS: Record<keyof SettingsDraft, string> = {
  name: 'Name', daily_standard_pct: 'A day counts at', lock_time: 'Day closes', miss_reflection_note: 'Voice note', miss_buddy_note: 'Buddy’s note', miss_pledge_kobo: 'Donation',
  leave_credits_per_month: 'Leave days', slept_off: 'I slept off', miss_notes_whatsapp: 'Notes on WhatsApp', module_quran: 'Qur’an', module_courses: 'Learn', module_money: 'Money',
  membership_fee_kobo: 'Price', trial_days: 'Trial',
  default_time_zone: 'Time zone', use_member_time_zone: 'Each member’s own time zone', quiet_start: 'Quiet hours start', quiet_end: 'Quiet hours end',
  salah_built_in: 'The five prayers on Today', module_community: 'Community', module_seasons: 'Seasons', module_shop: 'Coin shop', module_certificates: 'Certificates',
};
const WORDS: Record<string, string> = { ...SETTING_WORDS, asked_fee_kobo: 'Price asked for' };
/** The settings that decide whether a day counts, and what a missed one asks for. */
const RULES: ReadonlySet<string> = new Set<keyof SettingsDraft>(['daily_standard_pct', 'lock_time', 'miss_reflection_note', 'miss_buddy_note', 'miss_pledge_kobo',
  'leave_credits_per_month', 'slept_off', 'miss_notes_whatsapp']);
export const changesRules = (changes: Partial<SettingsDraft>) => Object.keys(changes).some((k) => RULES.has(k));
function said(key: string, v: unknown): string {
  if (v === null || v === undefined) return 'none';
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  if (key.endsWith('_kobo')) return Number(v) ? naira(Number(v)) : 'free';
  if (key === 'lock_time' || key === 'quiet_start' || key === 'quiet_end') return clock(String(v));
  if (key === 'daily_standard_pct') return `${String(v)}%`;
  if (key === 'trial_days') return `${String(v)} days`;
  return String(v);
}
/**
 * N-128: unsaved changes in plain words, one line each, before saving ("A day counts at: 90% (was 80%)").
 * `changes` holds only what changed, as changesBetween gives it.
 */
export function unsavedLines(was: SettingsDraft, changes: Partial<SettingsDraft>): string[] {
  return Object.entries(changes)
    .map(([k, to]) => `${WORDS[k]}: ${said(k, to)} (was ${said(k, (was as Record<string, unknown>)[k])})`);
}

/** A change from the audit log, in words. */
export function changeLine(c: SpaceChange): string {
  if (c.action === 'invite.made') return 'New invite link';
  if (c.action === 'invite.stopped') return 'Invite link stopped';
  const parts = Object.entries(c.changed ?? {}).filter(([k]) => WORDS[k]).map(([k, v]) => `${WORDS[k]}: ${said(k, v.from)} to ${said(k, v.to)}`);
  return parts.join(' · ') || 'Another setting';
}
