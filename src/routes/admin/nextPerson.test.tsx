import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminActionRequestsKey } from '../../lib/actionRequests';
import { queueKey } from '../../lib/adminMissed';
import { spaceExtensionsKey } from '../../lib/extensions';
import { adminPauseRequestsKey } from '../../lib/pauseRequests';
import { problemsKey } from '../../lib/problems';
import { adminShopKey, shopFlagKey } from '../../lib/shop';
import { adminStoreKey } from '../../lib/store';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// #830 (24 Dec): answer one person, and the next one's button comes up in the same place. A second tap right then answered for
// them too. Lists here never answer by themselves: each test puts them in, so it knows exactly when the next card came up.
const asked = vi.hoisted(() => ({ calls: [] as Array<[string, Record<string, unknown>]> }));
const DECIDES = ['decide_pause_request', 'decide_action_request', 'decide_extension', 'review_miss_item', 'decide_redemption', 'move_store_order', 'handle_problem_report', 'moderate_message'];
vi.mock('../../lib/supabase', async (importOriginal) => {
  const never: unknown = new Proxy(() => never, { get: (_, key) => (key === 'then' ? () => undefined : never) });
  const db = new Proxy({}, { get: (_, key) => (key !== 'rpc' ? never : (name: string, args: Record<string, unknown>) => {
    if (!DECIDES.includes(name)) return never;
    asked.calls.push([name, args]);
    return Promise.resolve({ data: null, error: null });
  }) });
  return { ...(await importOriginal<typeof import('../../lib/supabase')>()), supabase: () => db };
});

const S = TEST_SPACE.id;
const AT = '2027-03-10T09:00:00Z';
const history = { pauses: [], partial_pauses: 0, leave_days: 0, pardons: 0, missed_days: 0 };
const pause = (id: string) => ({
  id, status: 'waiting', start_day: '2027-03-11', end_day: '2027-03-12', effective_from: null, all_actions: true, reason: 'Travelling', note: null,
  photo_file_id: null, created_at: AT, decided_at: null, by_admin: false, member: { id, first_name: id, time_zone: null }, family: null, actions: [], overdue: [], history,
});
const extension = (id: string) => ({
  id, kind: 'donation', reason: 'Payday', deadline: '2027-04-10T22:00:00Z', status: 'pending', new_due_at: null, note: null, created_at: AT, decided_at: null,
  user_id: id, member: { first_name: id, time_zone: 'Africa/Lagos' },
});
const note = (id: string) => ({
  id, space_id: S, owner_id: id, member_id: id, day: '2027-03-09', kind: 'reflection_note', due_at: AT, min_seconds: 300, amount_kobo: null, status: 'submitted',
  note: null, submitted_at: AT, submitted_via: 'whatsapp', file_id: null, file: null, pct: 40,
  member: { first_name: id, gender: 'sister', time_zone: 'Africa/Lagos' }, owner: { first_name: id, gender: 'sister', time_zone: 'Africa/Lagos' },
});
const reward = (id: string, status = 'requested') => ({
  id, reward_name: 'Mug', coins: 1000, option: null, delivery: null, status, note: null, requested_at: AT, user_id: id, first_name: id,
});
const order = (id: string, status = 'paid') => ({
  id, code: id, status, items: [{ name: 'Tee', quantity: 1, detail: null }], total_kobo: 500000, delivery_id: 'd', delivery_name: 'Lagos', placed_at: AT, buyer: null, note: null,
});
const problem = (id: string) => ({ id, user_id: id, message: 'It broke', screen: null, app_version: null, created_at: AT, handled_at: null, member: { first_name: id } });
const report = (id: string) => ({ id, body: 'Hello', author: id, author_id: id, anonymous: false, reasons: ['Spam'], newest: AT });

const store = (orders: unknown[]) => ({ open: true, products: [], orders, delivery: [], contributed: { total_kobo: 0, undecided: 0, quarters: [] } });
const shop = (requests: unknown[]) => ({ rewards: [], requests });

const PAGES = [
  { page: 'Requests', at: '/admin/requests', key: adminPauseRequestsKey(S), two: [pause('a'), pause('b')], then: [pause('b')], tap: 'Approve', also: [[adminActionRequestsKey(S), []]] },
  { page: 'Extensions', at: '/admin/extensions', key: spaceExtensionsKey(S), two: [extension('a'), extension('b')], then: [extension('b')], tap: 'Approve' },
  { page: 'Missed days', at: '/admin/missed-days', key: queueKey(S), two: { items: [note('a'), note('b')], blocked3: [] }, then: { items: [note('b')], blocked3: [] }, tap: 'Confirm' },
  { page: 'Coin shop', at: '/admin/shop', key: adminShopKey(S), two: shop([reward('a'), reward('b')]), then: shop([reward('b')]), tap: 'Approve', also: [[shopFlagKey(S), true]] },
  { page: 'Coin shop, the same request', at: '/admin/shop', key: adminShopKey(S), two: shop([reward('a')]), then: shop([reward('a', 'approved')]), tap: 'Approve', next: 'Handed over', also: [[shopFlagKey(S), true]] },
  { page: 'Merch store', at: '/admin/store', key: adminStoreKey(S), two: store([order('a'), order('b')]), then: store([order('b')]), tap: /^Mark/ },
  { page: 'Problems', at: '/admin/problems', key: problemsKey(S), two: [problem('a'), problem('b')], then: [problem('b')], tap: 'Mark handled' },
  { page: 'Moderation queue', at: '/community/moderation', key: ['community', S, TEST_USER.id, 'reports'], two: [report('a'), report('b')], then: [report('b')], tap: 'Hide post', also: [[['community', S, TEST_USER.id, 'hidden'], []]] },
] as Array<{ page: string; at: string; key: readonly unknown[]; two: unknown; then: unknown; tap: string | RegExp; next?: string; also?: Array<[readonly unknown[], unknown]> }>;

let clock = 10_000;
beforeEach(() => { asked.calls = []; clock = 10_000; vi.spyOn(performance, 'now').mockImplementation(() => clock); });
afterEach(() => { vi.restoreAllMocks(); });

describe('answering one, and a second tap right after', () => {
  it.each(PAGES)('$page: the second tap is not taken for the next one', async ({ at, key, two, then, tap, next, also }) => {
    const view = renderApp(at, { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    vi.spyOn(view.queryClient, 'invalidateQueries').mockResolvedValue(); // the new list comes below, by hand
    for (const [k, data] of also ?? []) view.queryClient.setQueryData(k, data);
    view.queryClient.setQueryData(key, two);
    const first = (await screen.findAllByRole('button', { name: tap }))[0]!;
    fireEvent.click(first);
    fireEvent.click(first);
    await act(async () => { await Promise.resolve(); });
    expect(asked.calls, 'a double tap answers once').toHaveLength(1);

    await act(async () => { view.queryClient.setQueryData(key, then); await new Promise((drawn) => setTimeout(drawn, 20)); });
    const button = screen.getByRole('button', { name: next ?? tap });
    clock += 300;
    fireEvent.click(button);
    expect(asked.calls, 'a tap meant for the one before').toHaveLength(1);
    clock += 600;
    fireEvent.click(button);
    expect(asked.calls, 'a tap meant for this one').toHaveLength(2);
  });
});
