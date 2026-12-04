import { useQuery } from '@tanstack/react-query';
import { useSpace } from '../app/space';
import { useAuth } from './auth';
import type { MissStatus } from './missed';
import { supabase } from './supabase';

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

export const dateLabel = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(date + 'T00:00:00Z'));
