import { useQuery } from '@tanstack/react-query';
import type { ShareCard } from './shareCard';
import { isSupabaseConfigured, supabase } from './supabase';

/** G-02: seasons and their standings (07 C12). Points and ranks come from season_standings. */
export type Season = { id: string; title: string; rule: string | null; starts_on: string; ends_on: string };
export type SeasonStandings = {
  season: Season & { points_on_track: number; points_finish: number };
  days_left: number;
  families: { id: string; name: string; avg_points: number; place: number; members: number }[];
  top_members: { name: string; points: number; place: number; me: boolean }[];
  me: { points: number; on_track: number; finished: boolean; place: number | null; family_place: number | null; family_avg: number | null } | null;
};

export const seasonsKey = (spaceId: string) => ['seasons', spaceId] as const;
export const standingsKey = (seasonId: string) => ['season-standings', seasonId] as const;
export const leaderboardKey = (userId: string) => ['leaderboard-hidden', userId] as const;

export function useSeasons(spaceId: string) {
  return useQuery({
    queryKey: seasonsKey(spaceId),
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Season[]> => {
      const { data, error } = await supabase()
        .from('seasons')
        .select('id, title, rule, starts_on, ends_on')
        .eq('space_id', spaceId)
        .order('starts_on', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as Season[];
    },
  });
}

export function useSeasonStandings(seasonId: string | null) {
  return useQuery({
    queryKey: standingsKey(seasonId ?? 'none'),
    enabled: Boolean(seasonId) && isSupabaseConfigured,
    queryFn: async (): Promise<SeasonStandings> => {
      const { data, error } = await supabase().rpc('season_standings', { p_season: seasonId });
      if (error) throw error;
      return data as SeasonStandings;
    },
  });
}

/** Whether my name is hidden on individual leaderboards (I still take part). */
export function useLeaderboardHidden(userId: string | null) {
  return useQuery({
    queryKey: leaderboardKey(userId ?? 'none'),
    enabled: Boolean(userId) && isSupabaseConfigured,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase().from('profiles').select('leaderboard_hidden').eq('id', userId as string).single();
      if (error) throw error;
      return Boolean(data?.leaderboard_hidden);
    },
  });
}

export async function setLeaderboardHidden(userId: string, hidden: boolean): Promise<void> {
  const { error } = await supabase().from('profiles').update({ leaderboard_hidden: hidden }).eq('id', userId);
  if (error) throw error;
}

/** Today's date (YYYY-MM-DD) in the member's own clock, for "now running", "coming" and "ended". */
export function seasonPhase(season: Pick<Season, 'starts_on' | 'ends_on'>, today: string): 'coming' | 'running' | 'ended' {
  if (today < season.starts_on) return 'coming';
  return today > season.ends_on ? 'ended' : 'running';
}

const day = (iso: string) => new Date(`${iso}T12:00:00Z`);
/** "1 Jan to 31 Mar 2027" (the year once, at the end, when both are in it). */
export function seasonDates(season: Pick<Season, 'starts_on' | 'ends_on'>): string {
  const sameYear = season.starts_on.slice(0, 4) === season.ends_on.slice(0, 4);
  const from = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric', timeZone: 'UTC' }).format(day(season.starts_on));
  const to = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(day(season.ends_on));
  return `${from} to ${to}`;
}

/** "12 days left", "1 day left", then "Last day": it still counts, so it never says "0 days left". */
export const daysLeft = (n: number) => (n < 1 ? 'Last day' : `${n} ${n === 1 ? 'day' : 'days'} left`);

/** "1st", "2nd", "3rd", "11th", "22nd". */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
}

/** Today (YYYY-MM-DD) on the member's own clock. */
export function todayIn(timeZone?: string | null): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone ?? undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** The finisher's card (G-02, CARD-02): their points and place in the season. */
export function seasonCard(st: SeasonStandings, family?: string | null): ShareCard {
  const place = st.me?.place;
  const days = Math.round((day(st.season.ends_on).getTime() - day(st.season.starts_on).getTime()) / 86_400_000) + 1;
  return {
    sky: 'day',
    label: `${st.season.title.toUpperCase()} · COMPLETE`,
    value: (st.me?.points ?? 0).toLocaleString('en-GB'),
    unit: 'pts',
    line: place ? `${ordinal(place)} in all of WMT.` : 'On track to the end.',
    stats: [
      { value: String(days), label: 'days' },
      ...(family ? [{ value: family, label: 'family' }] : []),
    ],
  };
}
