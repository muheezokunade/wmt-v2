import type { QueryClient } from '@tanstack/react-query';
import { adminMembersKey } from '../../lib/adminMembers';
import { goalsKey, isoDate, monthStart, type Goal } from '../../lib/goals';
import {
  addDays, adminPauseRequestsKey, bookedPausesKey, myPauseRequestsKey, waitingPauseRequestsKey, type AdminPauseRequest, type BookedPause, type MyPauseRequest,
} from '../../lib/pauseRequests';

/** PAUSE-REQUEST: sample pause requests for /dev/you/pause and /dev/you/pause-requests (?none: none). */
export function seedPauseRequests(qc: QueryClient, spaceId: string, userId: string, params: URLSearchParams) {
  const today = isoDate(new Date());
  const tomorrow = addDays(today, 1);
  const none = params.has('none');
  const goals: Goal[] = [
    {
      id: 'g1', month: monthStart(new Date(`${tomorrow}T12:00:00`)), pillar: 'faith', title: 'Closer to the Quran', why: null, target_value: 30,
      target_unit: 'days', position: 0, dropped_from: null,
      actions: [
        { id: 'a1', title: "Read 2 pages of Qur'an", schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: true },
        { id: 'a2', title: 'Listen to a lecture', schedule: 'weekdays', days: null, anchor: 'evening', at_time: null, must: false },
      ],
    },
    {
      id: 'g2', month: monthStart(new Date(`${tomorrow}T12:00:00`)), pillar: 'health', title: 'Get fit', why: null, target_value: 12,
      target_unit: 'sessions', position: 1, dropped_from: null,
      actions: [{ id: 'a3', title: 'Gym session', schedule: 'days', days: [1, 3, 5], anchor: 'evening', at_time: null, must: false }],
    },
  ];
  qc.setQueryData(goalsKey(spaceId, userId, goals[0]!.month), goals);
  const mine: MyPauseRequest[] = none ? [] : [
    {
      id: 'm1', start_day: addDays(today, 4), end_day: addDays(today, 6), effective_from: null, all_actions: false, status: 'waiting',
      reason: 'I am travelling for my sister’s wedding and will be on the road.', note: null, has_photo: false,
      created_at: new Date().toISOString(), decided_at: null, by_admin: false, actions: ['Gym session'],
    },
    {
      id: 'm2', start_day: addDays(today, -20), end_day: addDays(today, -18), effective_from: null, all_actions: true, status: 'not_approved',
      reason: 'Work is very busy this week and I am tired.', note: 'Leave days suit this better. You have 2 left this month.', has_photo: false,
      created_at: new Date(Date.now() - 22 * 86_400_000).toISOString(), decided_at: new Date(Date.now() - 21 * 86_400_000).toISOString(),
      by_admin: false, actions: [],
    },
  ];
  qc.setQueryData(myPauseRequestsKey(spaceId), mine);
  // ?booked: one she booked herself before pauses needed an admin.
  const booked: BookedPause[] = params.has('booked') ? [{ id: 'b1', start_day: addDays(today, 9), end_day: addDays(today, 15) }] : [];
  qc.setQueryData(bookedPausesKey(spaceId), booked);
  const admin: AdminPauseRequest[] = none ? [] : [
    {
      id: 'p1', status: 'waiting', start_day: tomorrow, end_day: addDays(today, 7), effective_from: null, all_actions: true,
      reason: 'My mother is in hospital in Ibadan and I am with her this week.', note: null, photo_file_id: null,
      created_at: new Date().toISOString(), decided_at: null, by_admin: false,
      member: { id: 'u1', first_name: 'Halimah', time_zone: 'Africa/Lagos' }, family: 'Al-Noor', actions: [],
      history: { pauses: [], partial_pauses: 0, leave_days: 1, pardons: 0, missed_days: 1 },
    },
    {
      id: 'p2', status: 'waiting', start_day: addDays(today, 3), end_day: addDays(today, 4), effective_from: null, all_actions: false,
      reason: 'Recovering from a sprained ankle, so no gym this week.', note: null, photo_file_id: null,
      created_at: new Date().toISOString(), decided_at: null, by_admin: false,
      member: { id: 'u2', first_name: 'Tunde', time_zone: 'Africa/Lagos' }, family: 'Sabr', actions: ['Gym session', 'Morning walk'], overdue: ['missed_day', 'fee'],
      history: { pauses: [{ start_day: addDays(today, -40), end_day: addDays(today, -31) }], partial_pauses: 1, leave_days: 3, pardons: 2, missed_days: 6 },
    },
    {
      id: 'p3', status: 'approved', start_day: addDays(today, -6), end_day: addDays(today, -2), effective_from: addDays(today, -6), all_actions: true,
      reason: 'Raised on WhatsApp: travelling with no signal.', note: null, photo_file_id: null,
      created_at: new Date(Date.now() - 7 * 86_400_000).toISOString(), decided_at: new Date(Date.now() - 7 * 86_400_000).toISOString(), by_admin: true,
      member: { id: 'u3', first_name: 'Kareem', time_zone: 'Africa/Lagos' }, family: 'Al-Noor', actions: [],
      history: { pauses: [], partial_pauses: 0, leave_days: 0, pardons: 0, missed_days: 0 },
    },
  ];
  qc.setQueryData(adminPauseRequestsKey(spaceId), admin);
  qc.setQueryData(waitingPauseRequestsKey(spaceId), admin.filter((r) => r.status === 'waiting').length);
  if (!qc.getQueryData(adminMembersKey(spaceId))) qc.setQueryData(adminMembersKey(spaceId), []);
}
