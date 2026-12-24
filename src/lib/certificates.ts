import { useQuery } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from './supabase';

/** G-06: certificates with a public code (07 C11). */
export type Certificate = {
  id: string;
  kind: 'belt' | 'streak' | 'season' | 'course' | 'quran' | 'service';
  title: string;
  detail: string | null;
  code: string;
  issued_at: string;
  revoked_at: string | null;
};
export type Verified = { code: string; first_name: string; title: string; detail: string | null; space: string; issued_at: string; valid: boolean };

/** M-05: a belt or streak from before v2 is stored as "Reached in WMT before the new app". Members see the year instead. */
const plainDetail = <T extends { detail: string | null; issued_at: string }>(c: T): T =>
  c.detail === 'Reached in WMT before the new app' ? { ...c, detail: `Reached in ${new Date(c.issued_at).getFullYear()}` } : c;

export const certificatesKey = (userId: string) => ['certificates', userId] as const;

export function useMyCertificates(userId: string | null) {
  return useQuery({
    queryKey: certificatesKey(userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase()
        .from('certificates')
        .select('id, kind, title, detail, code, issued_at, revoked_at')
        .eq('user_id', userId as string)
        .order('issued_at', { ascending: false });
      if (error) throw error;
      return ((data ?? []) as Certificate[]).map(plainDetail);
    },
  });
}

/** The public check behind /verify/:code: null when there is no such certificate. */
export async function verifyCertificate(code: string): Promise<Verified | null> {
  const { data, error } = await supabase().rpc('verify_certificate', { p_code: code });
  if (error) throw error;
  return data ? plainDetail(data as Verified) : null;
}

export function useVerifiedCertificate(code: string) {
  return useQuery({
    queryKey: ['verify-certificate', code.toUpperCase()],
    enabled: isSupabaseConfigured && code.length > 0,
    retry: 1,
    queryFn: () => verifyCertificate(code),
  });
}

/** The address anyone can open to check a certificate. */
export const verifyUrl = (code: string) =>
  `${typeof window === 'undefined' ? 'https://app.wemovetomorrow.com' : window.location.origin}/verify/${code}`;

export const issuedOn = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
