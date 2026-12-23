import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/** In a file of its own because Today's first download needs this much of deactivate.ts and no more. */
export type InactiveSpace = { id: string; slug: string; name: string };
export const inactiveSpacesKey = (userId: string) => ['my-inactive-spaces', userId] as const;

/** The groups the signed-in member is deactivated in: asked only when they have no other group to open. */
export function useInactiveSpaces(userId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: inactiveSpacesKey(userId ?? 'none'),
    enabled: enabled && Boolean(userId),
    retry: false,
    queryFn: async (): Promise<InactiveSpace[]> => {
      const { data, error } = await supabase().rpc('my_deactivated_spaces');
      if (error) throw error;
      return (data ?? []) as InactiveSpace[];
    },
  });
}
