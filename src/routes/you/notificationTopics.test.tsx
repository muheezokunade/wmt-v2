import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as push from '../../lib/push';
import * as topics from '../../lib/notificationTopics';
import { badgeFor } from '../../lib/inbox';
import { TEST_USER, renderApp } from '../../test/renderApp';
import * as you from '../../lib/you';

// NOTIF-1/2/3: a toggle per notification topic in Settings → Notifications, and their icons in the bell.
vi.mock('../../lib/push', () => ({
  pushState: vi.fn(async () => 'on'), turnOnPush: vi.fn(), turnOffPush: vi.fn(), sendTestPush: vi.fn(), testPushAvailable: vi.fn(() => false),
}));
const mutate = vi.fn();
vi.mock('../../lib/notificationTopics', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/notificationTopics')>();
  return { ...real, useTopicsOff: vi.fn(() => ({ data: new Set(['missed_day']) })), useSetTopic: vi.fn(() => ({ mutate, isPending: false })) };
});
afterEach(() => vi.clearAllMocks());

const PROFILE: you.Profile = {
  id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', family_visibility_at: null,
  deletion_requested_at: null, created_at: '2026-11-03T09:00:00Z',
};

describe('NOTIF: notification topics in Settings', () => {
  it('lists the member\'s topics, on unless she turned one off, and saves a change', async () => {
    const user = userEvent.setup();
    const view = renderApp('/you/settings');
    view.queryClient.setQueryData(you.profileKey(TEST_USER.id), PROFILE);
    const buddy = await screen.findByRole('switch', { name: /Your buddy and family/ }, { timeout: 3000 });
    expect(buddy.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: /The morning after a missed day/ }).getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('switch', { name: /WhatsApp voice notes to confirm/ })).toBeNull();
    await user.click(buddy);
    expect(mutate).toHaveBeenCalledWith({ topic: 'buddy', on: false }, expect.anything());
    expect(vi.mocked(push.pushState)).toHaveBeenCalled();
  });

  it('keeps one list, with the admins-only topic marked', () => {
    expect(topics.NOTIFICATION_TOPICS.map((t) => [t.topic, Boolean(t.adminsOnly)])).toEqual([
      ['buddy', false], ['missed_day', false], ['voice_notes_waiting', true], ['belt', false], ['reply', false],
    ]);
  });

  it('gives each new notification its icon in the bell', () => {
    expect(badgeFor('system', '3 WhatsApp voice notes are waiting', 'voice_notes_waiting')).toBe('mic');
    expect(badgeFor('system', 'Aisha sent you a voice note', 'buddy')).toBe('mic');
    expect(badgeFor('system', 'Your family nudged you', 'buddy')).toBe('people');
    expect(badgeFor('system', 'Yesterday was missed', 'missed_day')).toBe('mic');
    expect(badgeFor('system', 'Amina is checking on you')).toBe('people');
  });

  it('NOTIF-4/5: a belt, a medal and a reply each have a toggle and an icon (medals only while they are on)', () => {
    expect(topics.NOTIFICATION_TOPICS.map((t) => t.topic)).toEqual(expect.arrayContaining(['belt', 'reply']));
    expect(topics.NOTIFICATION_TOPICS.some((t) => t.topic === 'medal')).toBe(false); // VITE_MEDALS is off in tests
    expect(badgeFor('system', "You've earned your Yellow belt 🎉", 'belt')).toBe('medal');
    expect(badgeFor('system', 'New medal: 30-day streak', 'medal')).toBe('medal');
    expect(badgeFor('system', 'Aisha replied to your rant', 'reply')).toBe('reply');
  });
});
