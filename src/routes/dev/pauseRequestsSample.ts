import type { QueryClient } from '@tanstack/react-query';
import { adminMembersKey, type AdminMember } from '../../lib/adminMembers';
import { goalsKey, isoDate, monthStart, type Goal } from '../../lib/goals';
import { adminActionRequestsKey, waitingActionRequestsKey, type AdminActionRequest } from '../../lib/actionRequests';
import {
  addDays, adminPauseRequestsKey, bookedPausesKey, endPreviewKey, memberTicksKey, myPauseRequestsKey, waitingPauseRequestsKey, type EndPreview, type AdminPauseRequest, type BookedPause, type MyPauseRequest,
} from '../../lib/pauseRequests';

/** END-PAUSE: the member chosen in "Pause a member" (?confirm), made up. */
const SAMPLE_MEMBER = {
  user_id: 'u6', first_name: 'Zainab', gender: 'sister', email: null, role: 'member', membership_status: 'active', joined_at: '2026-12-01',
  time_zone: 'Africa/Lagos', family_id: 'f2', family_name: 'Sabr', buddy_id: null, buddy_name: null, avg7: 82, missed7: 0, blocked: false,
  quiet_days: 0, xp: 340, coins: 6, streak: 9, leave_left: 2, subscription_status: 'active', trial_ends_at: null,
  current_period_end: addDays(isoDate(new Date()), 45), grace_ends_at: null, pardon_reviewer: false, set_up: true, status: 'on_track',
} as unknown as AdminMember;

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
  const booked: BookedPause[] = params.has('booked') ? [{ id: 'b1', start_day: addDays(today, 9), end_day: addDays(today, 15), created_at: new Date(Date.now() - 86_400_000).toISOString() }] : [];
  qc.setQueryData(bookedPausesKey(spaceId), booked);
  const admin: AdminPauseRequest[] = none ? [] : [
    {
      id: 'p1', status: 'waiting', start_day: tomorrow, end_day: addDays(today, 7), effective_from: null, all_actions: true,
      reason: 'My mother is in hospital in Ibadan and I am with her this week.', note: null, photo_file_id: null,
      created_at: new Date().toISOString(), decided_at: null, by_admin: false,
      member: { id: 'u1', first_name: 'Halimah', time_zone: 'Africa/Lagos' }, family: 'Al-Noor', actions: [], prayers_too: true,
      history: { pauses: [], partial_pauses: 0, leave_days: 1, pardons: 0, missed_days: 1 },
    },
    {
      id: 'p2', status: 'waiting', start_day: addDays(today, 3), end_day: addDays(today, 4), effective_from: null, all_actions: false,
      reason: 'Recovering from a sprained ankle, so no gym this week.', note: null, photo_file_id: null,
      created_at: new Date().toISOString(), decided_at: null, by_admin: false,
      member: { id: 'u2', first_name: 'Tunde', time_zone: 'Africa/Lagos' }, family: 'Sabr', actions: ['Gym session', 'Morning walk'], prayers_too: false, overdue: ['missed_day', 'fee'],
      history: { pauses: [{ start_day: addDays(today, -40), end_day: addDays(today, -31) }], partial_pauses: 1, leave_days: 3, pardons: 2, missed_days: 6 },
    },
    {
      id: 'p3', status: 'approved', start_day: addDays(today, -6), end_day: addDays(today, -2), effective_from: addDays(today, -6), all_actions: true,
      reason: 'Raised on WhatsApp: travelling with no signal.', note: null, photo_file_id: null,
      created_at: new Date(Date.now() - 7 * 86_400_000).toISOString(), decided_at: new Date(Date.now() - 7 * 86_400_000).toISOString(), by_admin: true,
      member: { id: 'u3', first_name: 'Kareem', time_zone: 'Africa/Lagos' }, family: 'Al-Noor', actions: [],
      history: { pauses: [], partial_pauses: 0, leave_days: 0, pardons: 0, missed_days: 0 },
    },
    // END-PAUSE: one running (set up by an admin two days ago) and one that hasn't started, both still endable.
    {
      id: 'p4', status: 'approved', start_day: addDays(today, -2), end_day: addDays(today, 4), effective_from: addDays(today, -2), all_actions: true,
      reason: 'Raised on WhatsApp: in hospital this week, with her mother.', note: null, photo_file_id: null,
      created_at: new Date(Date.now() - 2 * 86_400_000).toISOString(), decided_at: new Date(Date.now() - 2 * 86_400_000).toISOString(), by_admin: true,
      member: { id: 'u5', first_name: 'Zainab', time_zone: 'Africa/Lagos', gender: 'sister' }, family: 'Sabr', actions: [],
      history: { pauses: [], partial_pauses: 0, leave_days: 0, pardons: 0, missed_days: 0 },
      ending: { today },
    },
    {
      id: 'p5', status: 'approved', start_day: addDays(today, 3), end_day: addDays(today, 7), effective_from: addDays(today, 3), all_actions: true,
      reason: 'Travelling for a family wedding, with no signal for most of it.', note: null, photo_file_id: null,
      created_at: new Date(Date.now() - 86_400_000).toISOString(), decided_at: new Date(Date.now() - 86_400_000).toISOString(), by_admin: false,
      member: { id: 'u7', first_name: 'Ibrahim', time_zone: 'Africa/Lagos', gender: 'brother' }, family: 'Al-Noor', actions: [],
      history: { pauses: [], partial_pauses: 0, leave_days: 1, pardons: 0, missed_days: 0 },
      ending: { today },
    },
  ];
  // c605: ?covered: the member chosen in "Pause a member" (?confirm) is already paused with all actions on those days.
  if (params.has('covered')) {
    admin.push({ ...admin.find((r) => r.id === 'p4')!, id: 'p7', member: { id: 'u6', first_name: 'Zainab', time_zone: 'Africa/Lagos', gender: 'sister' },
      start_day: today, effective_from: today, end_day: addDays(today, 9), ending: { today } });
  }
  qc.setQueryData(adminPauseRequestsKey(spaceId), admin);
  // END-PAUSE: the dry runs the sheets show. p4 started two days ago: as a mistake, 1 day would count and 1 stay paused.
  qc.setQueryData(endPreviewKey('p4'), {
    today, fee_now: addDays(today, 49),
    end: { started: true, counted: 0, kept: 2, fee_after: addDays(today, 45) },
    mistake: { started: true, counted: 1, kept: 1, fee_after: addDays(today, 44) },
  } satisfies EndPreview);
  qc.setQueryData(endPreviewKey('p5'), {
    today, fee_now: addDays(today, 30), end: { started: false, counted: 0, kept: 0, fee_after: addDays(today, 25) }, mistake: null,
  } satisfies EndPreview);
  qc.setQueryData(waitingPauseRequestsKey(spaceId), admin.filter((r) => r.status === 'waiting').length);
  // CHANGE-REQUEST: a change and a delete waiting, and a change approved last week, in the same Requests list.
  const read = { title: "Read 2 pages of Qur'an", schedule: 'daily' as const, days: null, anchor: 'after_fajr' as const, at_time: null, must: true, amount: 1, target: null };
  const changes: AdminActionRequest[] = none ? [] : [
    {
      id: 'c1', kind: 'edit', status: 'waiting', before: read, after: { ...read, schedule: 'days', days: [1, 3, 5], anchor: 'evening', must: false, amount: 2 },
      reason: 'My new shift starts at 6am on Mondays, Wednesdays and Fridays.', note: null, photo_file_id: null, effective_from: null,
      created_at: new Date(Date.now() - 3_600_000).toISOString(), decided_at: null, goal: 'Closer to the Quran',
      member: { id: 'u4', first_name: 'Maryam', gender: 'sister', time_zone: 'Africa/Lagos' }, family: 'Sabr',
      history: { pause_requests: 1, change_requests: 0, pauses: [], leave_days: 2, pardons: 0, missed_days: 1 },
    },
    {
      id: 'c2', kind: 'delete', status: 'waiting', before: { ...read, title: 'Gym session', schedule: 'days', days: [1, 3, 5], anchor: 'evening', must: false },
      after: null, reason: 'The gym near my office closed and the next one is far away.', note: null, photo_file_id: null, effective_from: null,
      created_at: new Date(Date.now() - 1_800_000).toISOString(), decided_at: null, goal: 'Get fit',
      member: { id: 'u2', first_name: 'Tunde', gender: 'brother', time_zone: 'Africa/Lagos' }, family: 'Sabr',
      history: { pause_requests: 2, change_requests: 1, pauses: [{ start_day: addDays(today, -40), end_day: addDays(today, -31) }], leave_days: 3, pardons: 2, missed_days: 6 },
    },
    {
      id: 'c3', kind: 'edit', status: 'approved', before: { ...read, title: 'Walk 20 minutes', must: false }, after: { ...read, title: 'Walk 30 minutes', must: false },
      reason: 'I am ready for a longer walk now that my knee is better.', note: null, photo_file_id: null, effective_from: addDays(today, -4),
      created_at: new Date(Date.now() - 6 * 86_400_000).toISOString(), decided_at: new Date(Date.now() - 5 * 86_400_000).toISOString(), goal: 'Get fit',
      member: { id: 'u5', first_name: 'Aminat', gender: 'sister', time_zone: 'Africa/Lagos' }, family: 'Al-Noor',
      history: { pause_requests: 0, change_requests: 0, pauses: [], leave_days: 0, pardons: 0, missed_days: 0 },
    },
  ];
  qc.setQueryData(adminActionRequestsKey(spaceId), changes);
  qc.setQueryData(waitingActionRequestsKey(spaceId), changes.filter((r) => r.status === 'waiting').length);
  // END-PAUSE: ?confirm has a member to pause, with their family.
  if (params.has('confirm')) {
    // ?similar: another member whose name is one letter away (c599).
    qc.setQueryData(adminMembersKey(spaceId), params.has('similar')
      ? [SAMPLE_MEMBER, { ...SAMPLE_MEMBER, user_id: 'u7', first_name: 'Zaynab', joined_at: '2026-11-14', family_name: 'Al-Noor' }]
      : [SAMPLE_MEMBER]);
    // ?ticked: they ticked 7 actions today, the sign of a wrong name.
    qc.setQueryData(memberTicksKey(spaceId, SAMPLE_MEMBER.user_id), { today: params.has('ticked') ? 7 : 0, yesterday: params.has('ticked') ? 9 : 0 });
  }
  // FIND-MEMBER: ?find has made-up members to find by a few letters, two with one first name and two a letter apart.
  else if (params.has('find')) {
    const people: [string, string | null, string][] = [
      ['Halimah', 'Al-Noor', '2026-11-02'], ['Aisha', 'Al-Noor', '2026-11-08'], ['Aisha', 'Sabr', '2026-12-03'], ['Zainab', 'Sabr', '2026-12-01'],
      ['Zaynab', 'Al-Noor', '2026-11-14'], ['Bilal', 'Sabr', '2026-11-20'], ['Tunde', 'Sabr', '2026-12-10'], ['Kareem', null, '2026-12-15'],
    ];
    qc.setQueryData(adminMembersKey(spaceId), people.map(([first_name, family_name, joined_at], i) => ({ ...SAMPLE_MEMBER, user_id: `f${i}`, first_name, family_name, family_id: family_name, joined_at })));
  }
  else if (!qc.getQueryData(adminMembersKey(spaceId))) qc.setQueryData(adminMembersKey(spaceId), []);
}
