// JOIN-ANSWERS (UX Auditor, 22 Dec): the database fills in the name from the saved place as someone joins, but the app had
// read their profile just before, so on that very visit the welcome still asked for it, empty.
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as joinOpen from '../../lib/joinOpen';
import { FOCUS } from '../../lib/starterPlan'; // FOCUS moved to starterPlan in #789 (c4-launch join)
import { focusOptions } from '../../lib/seasonJoin';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

const server = vi.hoisted(() => ({ joined: false }));
vi.mock('../../lib/supabase', async (importOriginal) => {
  const rows = (table: string): unknown => {
    if (table === 'profiles') return { id: 'user-1', first_name: server.joined ? 'Hadiza' : null, gender: null, time_zone: 'Africa/Lagos', adult_confirmed_at: null };
    if (table === 'memberships') return server.joined ? [{ role: 'member', space: { id: 'space-wmt', slug: 'wmt', name: 'We Move Tomorrow', status: 'active' } }] : [];
    if (table === 'onboarding') return server.joined ? { step: 1, focus: ['quran'], blockers: [], completed_at: null, from_old_app: false } : null;
    return null;
  };
  // Any chain of filters, then the table's answer.
  const from = (table: string) => {
    // The welcome step is the slowest answer: it must be in before the app opens.
    const late = table === 'onboarding' ? 60 : 0;
    const answer = new Promise((done) => { setTimeout(() => done({ data: rows(table), error: null }), late); });
    const chain: unknown = new Proxy({}, { get: (_t, name) => (name === 'then' ? answer.then.bind(answer) : () => chain) });
    return chain;
  };
  const rpc = async (name: string) => {
    if (name === 'join_open_season' || name === 'join_space') { server.joined = true; return { data: 'space-wmt', error: null, status: 200 }; }
    return { data: null, error: null, status: 200 };
  };
  return { ...(await importOriginal<typeof import('../../lib/supabase')>()), isSupabaseConfigured: true, supabase: () => ({ from, rpc }) };
});
beforeEach(() => { server.joined = false; vi.spyOn(joinOpen, 'useJoinOpen').mockImplementation(() => ({ open: true, known: true, closed: false })); });
afterEach(() => { vi.restoreAllMocks(); window.localStorage.clear(); window.sessionStorage.clear(); });

const nameBox = async () => (await screen.findByLabelText('What should we call you?', undefined, { timeout: 5_000 })) as HTMLInputElement;

describe('JOIN-ANSWERS: on the visit where someone joins, step 1 has their name', () => {
  it('from "Join WMT 2027"', async () => {
    const view = renderApp('/today', { spaces: [] });
    await waitFor(() => expect(view.queryClient.getQueryData(['profile', TEST_USER.id])).toMatchObject({ first_name: null }));
    fireEvent.click(await screen.findByRole('button', { name: 'Join WMT 2027' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/1'));
    const box = await nameBox();
    await waitFor(() => expect(box.value).toBe('Hadiza')); // it's filled in just after it's drawn
  });

  it('from an invite link', async () => {
    const view = renderApp('/invite/abc123', { spaces: [] });
    view.queryClient.setQueryData(['profile', TEST_USER.id], { id: TEST_USER.id, first_name: null, gender: null, time_zone: 'Africa/Lagos' });
    // Straight there: no empty Today on the way.
    let today = false;
    const watch = new MutationObserver(() => { today ||= Boolean(document.querySelector('nav')); });
    watch.observe(document.body, { childList: true, subtree: true });
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/1'));
    watch.disconnect();
    expect(today, 'Today and its tabs showed first').toBe(false);
    expect(window.localStorage.getItem('wmt.space')).toBe(TEST_SPACE.id);
    const box = await nameBox();
    await waitFor(() => expect(box.value).toBe('Hadiza')); // it's filled in just after it's drawn
  });

  it('every word on the Join page is one the welcome knows', () => {
    const plain = (word: string) => word.toLowerCase().replace(/’/g, "'");
    expect(focusOptions.map(plain)).toEqual(FOCUS.map((f) => plain(f.label)));
  });
});
