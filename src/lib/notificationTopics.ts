import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { medalsEnabled } from './medals';
import { supabase } from './supabase';

/**
 * NOTIF-1/2/3: the notifications a member can turn off one by one (notifications.topic). A topic with no row in
 * notification_settings is on. Add a topic here and it gets its toggle in Settings → Notifications; the database
 * takes any lower-case name (private.queue_notification's p_topic).
 */
export type NotificationTopic = {
  topic: string;
  title: string;
  subline: string;
  /** Shown only to the Space's owner and admins. */
  adminsOnly?: boolean;
};

export const NOTIFICATION_TOPICS: readonly NotificationTopic[] = [
  { topic: 'buddy', title: 'Your buddy and family', subline: 'When your buddy sends you a voice note, or your family nudges you.' },
  { topic: 'missed_day', title: 'The morning after a missed day', subline: 'What you owe for yesterday, and by when.' },
  // ADMIN-WAITING (790000): the 9pm notice counts everything waiting, as Admin home does. The topic keeps its key, so a choice made stays.
  { topic: 'voice_notes_waiting', title: 'What’s waiting for you', subline: 'At 9pm, everything waiting for you as an admin, as Admin home counts it. Nothing is sent when nothing waits.', adminsOnly: true },
  // NOTIF-4/5. Medals only where medals are on (VITE_MEDALS), as their notifications are.
  { topic: 'belt', title: 'A new belt', subline: 'When you reach your next belt.' },
  ...(medalsEnabled ? [{ topic: 'medal', title: 'A new medal', subline: 'When you earn a medal, like a 30-day streak.' }] : []),
  { topic: 'reply', title: 'Replies to your rants and du\'as', subline: 'When someone replies. At most one for each post an hour.' },
];

export const notificationSettingsKey = (userId: string | null) => ['notification-settings', userId] as const;

/** Her topics that are off. */
export function useTopicsOff(userId: string | null) {
  return useQuery({
    queryKey: notificationSettingsKey(userId),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase().from('notification_settings').select('topic, enabled').eq('user_id', userId as string);
      if (error) throw error;
      return new Set(((data ?? []) as Array<{ topic: string; enabled: boolean }>).filter((r) => !r.enabled).map((r) => r.topic));
    },
  });
}

export function useSetTopic(userId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ topic, on }: { topic: string; on: boolean }) => {
      const { error } = await supabase().from('notification_settings')
        .upsert({ user_id: userId as string, topic, enabled: on, updated_at: new Date().toISOString() }, { onConflict: 'user_id,topic' });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationSettingsKey(userId) }),
  });
}
