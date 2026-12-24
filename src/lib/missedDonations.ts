import { useQuery } from '@tanstack/react-query';
import { useSpace } from '../app/space';
import { useAuth } from './auth';
import type { MissStatus } from './missed';
import { supabase } from './supabase';
import { formatClock, formatTimeIn } from './time';

export type DonationPeriod = 'today' | 'month' | 'all';
export type DonationItem = {
  id: string; day: string; due_at: string; amount_kobo: number; status: MissStatus; proof_date: string | null;
};
export type DonationData = {
  time_zone: string; today: string; periods: Record<DonationPeriod, { amount: string; count: number }>;
  unpaid: DonationItem | null; awaiting: number; history: DonationItem[]; more: boolean;
};

export const missedDonationsKey = ['missed-donations'] as const;
export function useMissedDonations(page = 1) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  return useQuery({
    queryKey: [...missedDonationsKey, space, user, page],
    enabled: !!user,
    queryFn: async (): Promise<DonationData> => {
      const { data, error } = await supabase().rpc('my_missed_donations', { p_space: space, p_page: page });
      if (error) throw error;
      return data as DonationData;
    },
    refetchInterval: 60_000,
  });
}

export function donationNaira(amount: string | number) {
  const kobo = BigInt(amount);
  const fraction = kobo % 100n;
  return '₦' + (kobo / 100n).toLocaleString('en-NG') + (fraction ? '.' + String(fraction).padStart(2, '0') : '');
}

/**
 * M-43: "due by Tue 22 Dec", with the hour when it falls early enough that the day alone would mislead
 * ("due by Tue 22 Dec, 3:00am"), and on the day itself "due by 11:00pm today". The hour is rounded down, never up.
 */
export function dueBy(at: Date, timeZone: string, now = new Date()) {
  const inZone = (date: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone, ...options }).format(date);
  const day = inZone(at, { weekday: 'short', day: 'numeric', month: 'short' });
  if (at <= now) return `was due ${day}`;
  const hour = Number(inZone(at, { hour: '2-digit', hourCycle: 'h23' }));
  const today = day === inZone(now, { weekday: 'short', day: 'numeric', month: 'short' });
  // In its last hour, the exact minute matters.
  const time = at.getTime() - now.getTime() < 3_600_000 ? formatTimeIn(at, timeZone) : formatClock(hour, 0);
  return today ? `due by ${time} today` : `due by ${day}${hour < 18 ? ', ' + time : ''}`;
}

export const dateLabel = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(date + 'T00:00:00Z'));
