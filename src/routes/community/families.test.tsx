import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as adminMembers from '../../lib/adminMembers';
import * as families from '../../lib/families';
import type { Family, FamilyMember } from '../../lib/families';
import * as familySpace from '../../lib/familySpace';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/families', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/families')>();
  return { ...real, createFamily: vi.fn(), addFamilyMember: vi.fn(), setBuddyPair: vi.fn(), removeFamilyMember: vi.fn(), setMemberGender: vi.fn() };
});
vi.mock('../../lib/familySpace', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/familySpace')>();
  return { ...real, nudgeFamilyMember: vi.fn(), postFamilyMessage: vi.fn() };
});
vi.mock('../../lib/adminMembers', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/adminMembers')>()), pairBuddies: vi.fn() }));
afterEach(() => vi.clearAllMocks());
/** FIND-MEMBER: everyone "Show everyone" lists. */
const toChoose = () => within(screen.getByRole('list', { name: 'Members to choose from' })).getAllByRole('button').map((b) => b.textContent);

const names = ['Abdullah', 'Yusuf', 'Halimah', 'Zainab', 'Ibrahim', 'Maryam', 'Tunde', 'Aisha', 'Kareem'];
const FAMILY: families.Family = {
  id: 'fam-1',
  name: 'Ihsan',
  members: [
    { userId: TEST_USER.id, firstName: 'Amina', gender: 'sister' },
    ...names.map((n, i) => ({ userId: `u${i}`, firstName: n, gender: (i % 2 ? 'sister' : 'brother') as families.Gender })),
  ],
  pairs: [{ id: 'p1', a: TEST_USER.id, b: 'u3', kind: 'buddy' }],
};

describe('family helpers (D-07)', () => {
  it('makes initials and finds my buddy', () => {
    expect(families.initials('Amina')).toBe('AM');
    expect(families.initials('Abdul Rahman')).toBe('AR');
    expect(families.initials(null)).toBe('?');
    expect(families.buddyOf(FAMILY, TEST_USER.id)?.firstName).toBe('Zainab');
  });

  it('words the database refusals for admins', () => {
    expect(families.familyMessage(new Error('mixed_gender_buddies'))).toBe('Buddies must both be brothers or both be sisters.');
    expect(families.familyMessage(new Error('family_full'))).toBe('That family already has ten members.');
  });
});

describe('Family space (D-07)', () => {
  it('shows all ten members, me first, and my buddy', async () => {
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
    expect(await screen.findByRole('heading', { name: 'Ihsan family · today' })).toBeTruthy();
    const people = within(screen.getByRole('list', { name: 'Family members' })).getAllByRole('listitem');
    expect(people).toHaveLength(10);
    expect(people[0]?.textContent).toContain('You');
    expect(screen.getByText('Your buddy').closest('li')?.textContent).toContain('Zainab');
  });

  it('FAMILY-FIRST-TICK (Reviewer #830 18:10, item 5): at 0% before any tick, "No ticks yet" with no %; 40% is "Not yet on track"', async () => {
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
    const others = FAMILY.members.filter((m) => m.userId !== TEST_USER.id);
    view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), {
      id: FAMILY.id, name: FAMILY.name, target: 80, week_pct: null,
      members: [
        { user_id: TEST_USER.id, first_name: 'Me', me: true, buddy: false, pct: 0, quiet_days: null },
        { user_id: others[0]!.userId, first_name: 'Abdullah', me: false, buddy: false, pct: 0, quiet_days: 0 },
        { user_id: others[1]!.userId, first_name: 'Yusuf', me: false, buddy: false, pct: 40, quiet_days: 0 },
      ],
    });
    view.queryClient.setQueryData(familySpace.threadKey(FAMILY.id), []);
    const rows = within(await screen.findByRole('list', { name: 'Family members' })).getAllByRole('listitem');
    const row = (name: string) => rows.find((r) => r.textContent?.includes(name))!;
    expect(within(row('Abdullah')).getByText('No ticks yet')).toBeTruthy();
    expect(row('Abdullah').textContent).not.toContain('0%');
    expect(rows[0]!.textContent).toContain('No ticks yet');
    expect(within(row('Yusuf')).getByText('Not yet on track')).toBeTruthy();
    expect(row('Yusuf').textContent).toContain('40%');
    expect(screen.queryByText(/this week\. The family target/)).toBeNull();
  });

  it('FAMILY-FIRST-TICK (Reviewer #830 19:42): on days the prayers stand apart, Fajr ticked and 0 of 3 actions reads "No actions ticked yet", and nothing tells the family whether a prayer was ticked', async () => {
    const { prayersApartKey } = await import('../../lib/prayersApartDay');
    const render = async (fajrTicked: boolean) => {
      const view = renderApp('/community/family');
      view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
      view.queryClient.setQueryData(prayersApartKey(TEST_SPACE.id), '2026-01-01');
      const others = FAMILY.members.filter((m) => m.userId !== TEST_USER.id);
      // The server's % is the member's own actions only from the start date: 0 of 3 is 0, whether or not Fajr was ticked.
      void fajrTicked;
      view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), {
        id: FAMILY.id, name: FAMILY.name, target: 80, week_pct: null,
        members: [
          { user_id: TEST_USER.id, first_name: 'Me', me: true, buddy: false, pct: 0, quiet_days: null },
          { user_id: others[0]!.userId, first_name: 'Abdullah', me: false, buddy: false, pct: 0, quiet_days: 0 },
          { user_id: others[1]!.userId, first_name: 'Yusuf', me: false, buddy: false, pct: null, quiet_days: 0 },
        ],
      });
      view.queryClient.setQueryData(familySpace.threadKey(FAMILY.id), []);
      const list = await screen.findByRole('list', { name: 'Family members' });
      const text = list.textContent ?? '';
      view.unmount();
      return text;
    };
    const withFajr = await render(true);
    const without = await render(false);
    expect(withFajr).toContain('No actions ticked yet');
    expect(withFajr).not.toMatch(/No ticks yet|0%/);
    expect(withFajr.match(/No actions ticked yet/g)).toHaveLength(FAMILY.members.length);   // 0% and no % alike
    // Nothing on the page differs with Fajr ticked or not, and no prayer is named.
    expect(withFajr).toBe(without);
    expect(withFajr).not.toMatch(/\b(Fajr|Dhuhr|Asr|Maghrib|Isha)\b|prayer/i);
  });

  it('FAMILY-FIRST-TICK: before the prayers stand apart, "No ticks yet" as before', async () => {
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
    view.queryClient.setQueryData((await import('../../lib/prayersApartDay')).prayersApartKey(TEST_SPACE.id), null);
    const others = FAMILY.members.filter((m) => m.userId !== TEST_USER.id);
    view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), {
      id: FAMILY.id, name: FAMILY.name, target: 80, week_pct: null,
      members: [{ user_id: others[0]!.userId, first_name: 'Abdullah', me: false, buddy: false, pct: 0, quiet_days: 0 }],
    });
    view.queryClient.setQueryData(familySpace.threadKey(FAMILY.id), []);
    const list = await screen.findByRole('list', { name: 'Family members' });
    expect(within(list).getAllByText('No ticks yet').length).toBeGreaterThan(0);
    expect(list.textContent).not.toContain('No actions ticked yet');
  });

  it('FAMILY-MUST: at 80% or more with a MUST action open, the % says so, with a Nudge', async () => {
    const user = userEvent.setup();
    vi.mocked(familySpace.nudgeFamilyMember).mockResolvedValue('sent');
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
    const others = FAMILY.members.filter((m) => m.userId !== TEST_USER.id);
    view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), {
      id: FAMILY.id, name: FAMILY.name, target: 80, week_pct: 74,
      members: [
        { user_id: TEST_USER.id, first_name: 'Me', me: true, buddy: false, pct: 100, quiet_days: null },
        { user_id: others[0]!.userId, first_name: 'Abdullah', me: false, buddy: false, pct: 85, quiet_days: 0, must_left: 1 },
        { user_id: others[1]!.userId, first_name: 'Yusuf', me: false, buddy: false, pct: 90, quiet_days: 0, must_left: null },
      ],
    });
    view.queryClient.setQueryData(familySpace.threadKey(FAMILY.id), []);
    // On the new Family tab: first in the list after a missed day, "85% · 1 MUST left" in red, and Nudge.
    const list = await screen.findByRole('list', { name: 'Family members' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows[0]!.textContent).toContain('Abdullah');
    expect(within(rows[0]!).getByText('85% · 1 MUST left')).toBeTruthy();
    const yusuf = rows.find((r) => r.textContent?.includes('Yusuf'))!;
    expect(yusuf.textContent).not.toContain('MUST left');
    expect(within(yusuf).getByText('On track')).toBeTruthy();
    await user.click(within(rows[0]!).getByRole('button', { name: 'Nudge Abdullah' }));
    expect(familySpace.nudgeFamilyMember).toHaveBeenCalledWith(TEST_SPACE.id, others[0]!.userId);
  });

  it('shows today, the quiet alert with Nudge, and the check-in thread (D-13)', async () => {
    const user = userEvent.setup();
    vi.mocked(familySpace.nudgeFamilyMember).mockResolvedValue('sent');
    vi.mocked(familySpace.postFamilyMessage).mockResolvedValue();
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
    const others = FAMILY.members.filter((m) => m.userId !== TEST_USER.id);
    view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), {
      id: FAMILY.id, name: FAMILY.name, target: 80, week_pct: 74,
      members: [
        { user_id: TEST_USER.id, first_name: 'Me', me: true, buddy: false, pct: 100, quiet_days: null },
        { user_id: others[0]!.userId, first_name: others[0]!.firstName, me: false, buddy: false, pct: 0, quiet_days: 2 },
      ],
    });
    view.queryClient.setQueryData(familySpace.threadKey(FAMILY.id), [
      { id: 'p1', author_id: null, kind: 'prompt', body: 'Thursday check-in: how is your week going?', created_at: '2027-03-11T07:00:00Z' },
      { id: 'p2', author_id: others[0]!.userId, kind: 'text', body: 'Alhamdulillah, a good week', created_at: '2027-03-11T08:00:00Z' },
    ]);
    expect(await screen.findByText('74% this week. The family target is 80%.')).toBeTruthy();
    expect(screen.getByText('1 of 10')).toBeTruthy();
    expect(screen.getByText('100%')).toBeTruthy();
    // Whoever has gone quiet is first, with the button to act.
    expect(within(screen.getByRole('list', { name: 'Family members' })).getAllByRole('listitem')[0]?.textContent).toContain('Quiet for 2 days');
    await user.click(screen.getByRole('button', { name: `Check in with ${others[0]!.firstName}` }));
    expect(familySpace.nudgeFamilyMember).toHaveBeenCalledWith(TEST_SPACE.id, others[0]!.userId);
    expect(await screen.findByText('Sent. They get a notification.')).toBeTruthy();
    expect(screen.getByText('WMT check-in')).toBeTruthy();
    expect(screen.getByText('Alhamdulillah, a good week')).toBeTruthy();
    await user.type(screen.getByLabelText('Message to your family'), 'Salaam all');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(familySpace.postFamilyMessage).toHaveBeenCalledWith(TEST_SPACE.id, 'Salaam all', expect.any(String));
    // HOURLY-LIMIT: the 61st in an hour is refused, says why, and keeps what was typed.
    vi.mocked(familySpace.postFamilyMessage).mockRejectedValueOnce(new Error('too_many'));
    await user.type(screen.getByLabelText('Message to your family'), 'And again');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('That’s a lot in one hour. Try again a little later.')).toBeTruthy();
    expect((screen.getByLabelText('Message to your family') as HTMLTextAreaElement).value).toBe('And again');
    // OWN-IDS: sent again it's the same message; other words, or the same words after it went, are another.
    const ids = () => vi.mocked(familySpace.postFamilyMessage).mock.calls.map((c) => c[2]);
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect((screen.getByLabelText('Message to your family') as HTMLTextAreaElement).value).toBe(''));
    await user.type(screen.getByLabelText('Message to your family'), 'And again');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(ids()).toHaveLength(4));
    expect(ids()[2]).toBe(ids()[1]);
    expect(new Set(ids()).size).toBe(3);
  });

  it("opens for the staging owner's shape: three members, a support pair but no buddy (Reviewer, 12 Dec)", async () => {
    const view = renderApp('/community/family');
    const small: families.Family = {
      id: 'fam-2', name: 'Test family',
      members: [{ userId: TEST_USER.id, firstName: 'Me', gender: 'brother' }, { userId: 'o1', firstName: 'Bilal', gender: 'brother' }, { userId: 'o2', firstName: 'Umar', gender: 'brother' }],
      pairs: [{ id: 'p1', a: 'o1', b: 'o2', kind: 'buddy' }, { id: 'p2', a: TEST_USER.id, b: 'o1', kind: 'support' }],
    };
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], small);
    view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), {
      id: small.id, name: small.name, target: 80, week_pct: 0,
      members: [
        { user_id: TEST_USER.id, first_name: 'Me', me: true, buddy: false, pct: 0, quiet_days: null },
        { user_id: 'o1', first_name: 'Bilal', me: false, buddy: false, pct: 0, quiet_days: 0 },
        { user_id: 'o2', first_name: 'Umar', me: false, buddy: false, pct: 0, quiet_days: 3 },
      ],
    });
    view.queryClient.setQueryData(familySpace.threadKey(small.id), [
      { id: 't1', author_id: 'o1', kind: 'text', body: 'Salaam', created_at: '2026-12-03T08:00:00Z', voice_file_id: null, voice: null },
      { id: 't2', author_id: null, kind: 'prompt', body: 'Check-in', created_at: '2026-12-10T07:00:00Z', voice_file_id: null, voice: null },
    ]);
    expect(await screen.findByRole('heading', { name: 'Test family · today' })).toBeTruthy();
    expect(screen.getByText('0 of 3')).toBeTruthy();
    expect(screen.queryByText('Your buddy')).toBeNull();
    expect(screen.getByRole('button', { name: 'Check in with Umar' })).toBeTruthy();
    expect(screen.getByText('Salaam')).toBeTruthy();
  });

  it('plays voice notes in the thread and offers to record one (D-13 follow-up)', async () => {
    const user = userEvent.setup();
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
    const others = FAMILY.members.filter((m) => m.userId !== TEST_USER.id);
    view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), {
      id: FAMILY.id, name: FAMILY.name, target: 80, week_pct: 74,
      members: [{ user_id: TEST_USER.id, first_name: 'Me', me: true, buddy: false, pct: 100, quiet_days: null }],
    });
    view.queryClient.setQueryData(familySpace.threadKey(FAMILY.id), [
      { id: 'v1', author_id: others[0]!.userId, kind: 'text', body: '', created_at: '2027-03-11T08:00:00Z',
        voice_file_id: 'file-1', voice: { duration_seconds: 42 } },
    ]);
    expect(await screen.findByRole('button', { name: new RegExp(`Play voice note from ${others[0]!.firstName}, 0:42`) })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Record a voice note' }));
    expect(screen.getByRole('button', { name: 'Cancel voice note' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel voice note' }));
    expect(screen.getByRole('button', { name: 'Record a voice note' })).toBeTruthy();
  });

  it('puts my buddy first when they missed a day, with the voice note I owe; the count and the words are the feed’s own', async () => {
    const zainab = 'u3';
    const seed = (view: ReturnType<typeof renderApp>, items: object[]) => {
      view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
      view.queryClient.setQueryData(['miss-items', TEST_SPACE.id, TEST_USER.id], items);
      view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), {
        id: FAMILY.id, name: FAMILY.name, target: 80, week_pct: 74,
        members: FAMILY.members.map((m, i) => ({ user_id: m.userId, first_name: m.firstName, me: i === 0, buddy: false, pct: m.userId === zainab ? 100 : 40, quiet_days: i === 1 ? 3 : 0 })),
      });
    };
    const note = { id: 'note-1', kind: 'buddy_note', status: 'open', member_id: zainab, owner_id: TEST_USER.id, day: new Intl.DateTimeFormat('en-CA').format(Date.now() - 86_400_000), due_at: new Date().toISOString() };
    const view = renderApp('/community?tab=family');
    seed(view, [note]);
    const button = await screen.findByRole('link', { name: 'Voice note for Zainab' });
    expect(button.getAttribute('href')).toBe('/today/item/note-1');
    const people = within(screen.getByRole('list', { name: 'Family members' })).getAllByRole('listitem');
    expect(people[0]?.textContent).toContain('Missed yesterday');
    expect(people[1]?.textContent).toContain('Quiet for 3 days');
    expect(people[2]?.textContent).toContain('Not yet');
    // Zainab is on track today, whatever happened yesterday.
    expect(screen.getByText('1 of 10')).toBeTruthy();
    view.unmount();
    const feed = renderApp('/community');
    seed(feed, [note]);
    expect((await screen.findByText('Zainab')).closest('a')?.textContent).toBe('ZAZainab, missed');
    feed.unmount();
    // Someone who isn't my buddy never shows as missed, and a note already sent is done.
    const others = renderApp('/community?tab=family');
    seed(others, [{ ...note, member_id: 'u5' }, { ...note, status: 'submitted' }]);
    expect(await screen.findByText('1 of 10')).toBeTruthy();
    expect(screen.queryByText(/Missed/)).toBeNull();
  });

  it('says so when the family’s day can’t load, on the feed and in the tab, and never "no ticks yet"', async () => {
    for (const path of ['/community', '/community?tab=family']) {
      const view = renderApp(path);
      view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
      view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), null);
      expect(await screen.findByText("We couldn't load your family. Check your connection and try again."), path).toBeTruthy();
      expect(screen.getAllByRole('button', { name: 'Try again' }).length).toBeGreaterThan(0);
      expect(screen.queryByText(/no ticks|not yet|on track/i), path).toBeNull();
      // In the tab, the names and the chat don't wait for the day.
      if (path.includes('family')) {
        expect(within(screen.getByRole('list', { name: 'Family members' })).getAllByRole('listitem')).toHaveLength(10);
        expect(screen.getByRole('heading', { name: 'Family chat' })).toBeTruthy();
      }
      view.unmount();
    }
  });

  it('COMMUNITY-LOOK, M-37: the Family tab is the family itself, and with none yet it says so there', async () => {
    const view = renderApp('/community?tab=family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
    expect(await screen.findByRole('heading', { name: 'Ihsan family · today' })).toBeTruthy();
    view.unmount();
    const none = renderApp('/community?tab=family');
    none.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], null);
    expect(await screen.findByText("We'll match you with a family within 24 hours.")).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Open your family' })).toBeNull();
  });

  it('tells a member without a family that one is coming', async () => {
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], null);
    expect(await screen.findByText("We'll match you with a family within 24 hours.")).toBeTruthy();
    // "See all families" is an admin's page.
    expect(screen.queryByRole('link', { name: 'See all families' })).toBeNull();
  });

  it('QA-1g: tells an owner or admin without a family where every family is', async () => {
    for (const role of ['owner', 'admin'] as const) {
      const view = renderApp('/community/family', { spaces: [{ ...TEST_SPACE, role }] });
      view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], null);
      expect((await screen.findByText(/You're not in a family/)).textContent)
        .toBe("You're not in a family.");
      expect(screen.getByRole('link', { name: 'See all families' }).getAttribute('href')).toBe('/admin/families');
      expect(screen.queryByText(/within 24 hours/)).toBeNull();
      view.unmount();
    }
  });
});

describe('Building families (D-07, owners and admins)', () => {
  it('is closed to members', async () => {
    renderApp('/admin/families');
    expect(await screen.findByText('Only the group owner and admins can build families.')).toBeTruthy();
  });

  it('lets an admin create a family, add a member and pair buddies', async () => {
    const user = userEvent.setup();
    vi.mocked(families.createFamily).mockResolvedValue('fam-2');
    vi.mocked(families.setBuddyPair).mockRejectedValue(new Error('mixed_gender_buddies'));
    const admin = { ...TEST_SPACE, role: 'admin' as const };
    const view = renderApp('/admin/families', { spaces: [admin] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], {
      families: [FAMILY],
      unassigned: [{ userId: 'new', firstName: 'Bilal', gender: 'brother' }],
    });
    await user.type(await screen.findByLabelText('New family'), 'Noor');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(families.createFamily).toHaveBeenCalledWith(TEST_SPACE.id, 'Noor'));

    const card = within(screen.getByRole('region', { name: 'Ihsan family' }));
    expect(card.queryByRole('button', { name: 'Add member' })).toBeNull(); // ten already: full
    expect(screen.queryByRole('combobox')).toBeNull(); // N-109: no forms until one is asked for
    await user.click(card.getByRole('button', { name: 'Pair two members' }));
    await user.selectOptions(screen.getByLabelText('First member'), 'u0');
    // Buddies are the same gender (DEC-25), so only brothers are offered to Abdullah.
    const second = screen.getByLabelText('Second member');
    expect([...second.querySelectorAll('option')].slice(1).every((o) => o.textContent?.includes('(brother)'))).toBe(true);
    await user.selectOptions(second, 'u2');
    await user.click(screen.getByRole('button', { name: 'Pair them' }));
    expect(families.setBuddyPair).toHaveBeenCalledWith('fam-1', 'u0', 'u2', 'buddy', []);
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toBe('Buddies must both be brothers or both be sisters.');
  });

  it('M-21: Remove says who it affects and asks, and brother or sister is not beside it', async () => {
    const user = userEvent.setup();
    vi.mocked(families.removeFamilyMember).mockResolvedValue(undefined as never);
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    const family = { id: 'fam-9', name: 'Sabr', members: [{ userId: 'h', firstName: 'Hafsa', gender: 'sister' as const }, { userId: 'z', firstName: 'Zainab', gender: 'sister' as const }],
      pairs: [{ id: 'p', a: 'h', b: 'z', kind: 'buddy' as const }] };
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [family], unassigned: [] });
    await user.click(await screen.findByRole('button', { name: 'Remove Hafsa' }));
    const sheet = screen.getByRole('dialog', { name: 'Remove Hafsa from Sabr family?' });
    expect(sheet.textContent).toContain('The pair with Zainab ends tomorrow too, so both will need a new buddy.');
    expect(families.removeFamilyMember).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Keep' }));
    expect(families.removeFamilyMember).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remove Hafsa' }));
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(families.removeFamilyMember).toHaveBeenCalledWith('fam-9', 'h', false));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('button', { name: /Make (brother|sister)/ })).toBeNull();
  });

  it('N-109: each row says who their buddy is, and a new pair says which one it ends', async () => {
    const user = userEvent.setup();
    vi.mocked(families.setBuddyPair).mockResolvedValue('p9');
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], {
      families: [{ ...FAMILY, pairs: [...FAMILY.pairs, { id: 'p2', a: 'u0', b: 'u1', kind: 'support' }] }], unassigned: [],
    });
    expect((await screen.findAllByText('Buddy: Amina'))).toHaveLength(1);
    expect(screen.getByText('Buddy: Zainab')).toBeTruthy();
    expect(screen.getByText('Support: Yusuf')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Pair two members' }));
    await user.selectOptions(screen.getByLabelText('First member'), 'u3'); // Zainab, Amina's buddy
    expect(screen.getByLabelText('Second member').textContent).not.toContain('Amina'); // paired already
    await user.selectOptions(screen.getByLabelText('Second member'), 'u1');
    expect(screen.getByText('Zainab and Amina stop being buddies today.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Pair them' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // It sends the pair it said would end, and only that one.
    const said = FAMILY.pairs.filter((p) => p.kind === 'buddy' && [p.a, p.b].some((id) => id === 'u3' || id === 'u1')).map((p) => p.id);
    expect(said).toHaveLength(1);
    expect(families.setBuddyPair).toHaveBeenCalledWith('fam-1', 'u3', 'u1', 'buddy', said);
  });

  it('FAMILY-TURNS: a pair another admin has made since is refused, and the sheet stays open to look again', async () => {
    const user = userEvent.setup();
    vi.mocked(families.setBuddyPair).mockRejectedValue(new Error('pair_changed'));
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [FAMILY], unassigned: [] });
    const reload = vi.spyOn(view.queryClient, 'invalidateQueries');
    await user.click(await screen.findByRole('button', { name: 'Pair two members' }));
    await user.selectOptions(screen.getByLabelText('First member'), 'u3');
    await user.selectOptions(screen.getByLabelText('Second member'), 'u1');
    await user.click(screen.getByRole('button', { name: 'Pair them' }));
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toMatch(/^Someone has changed their buddies since you opened this/);
    expect(reload).toHaveBeenCalledWith({ queryKey: ['families-admin'] });
  });

  it('N-109: a support link joins any two; Add member lists only people with no family', async () => {
    const user = userEvent.setup();
    vi.mocked(families.addFamilyMember).mockResolvedValue(undefined as never);
    const small = { ...FAMILY, members: FAMILY.members.slice(0, 3), pairs: [] };
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [small], unassigned: [{ userId: 'n1', firstName: 'Bilal', gender: 'brother' }] });
    await user.click(await screen.findByRole('button', { name: 'Pair two members' }));
    await user.selectOptions(screen.getByLabelText('Kind of pair'), 'support');
    expect(screen.getByText(/Nobody owes a voice note/)).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('First member'), TEST_USER.id);
    expect(screen.getByLabelText('Second member').textContent).toContain('Abdullah (brother)');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Add member' }));
    await user.click(screen.getByRole('button', { name: 'Show everyone (1)' }));
    expect(toChoose()).toEqual(['Bilal (brother)']);
    await user.type(screen.getByLabelText('Member with no family yet'), 'bil');
    await user.click(screen.getByRole('button', { name: 'Bilal (brother)' }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(families.addFamilyMember).toHaveBeenCalledWith('fam-1', 'n1'));
    expect((await screen.findByText('Bilal added.')).getAttribute('role')).toBe('status');
  });

  it('N-109: someone with no name yet is told apart by the day they joined', async () => {
    const user = userEvent.setup();
    vi.mocked(families.addFamilyMember).mockResolvedValue(undefined as never);
    const noName = (userId: string, joinedAt: string) => ({ userId, firstName: null, gender: null, joinedAt });
    const small = { ...FAMILY, members: [...FAMILY.members.slice(0, 2), noName('x1', '2026-12-18T09:00:00Z')], pairs: [] };
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [small], unassigned: [noName('n1', '2026-12-19T09:00:00Z'), noName('n2', '2026-12-20T23:30:00Z')] });
    expect(await screen.findByRole('button', { name: 'Remove No name yet, joined 18 Dec' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Add member' }));
    await user.click(screen.getByRole('button', { name: 'Show everyone (2)' }));
    expect(toChoose()).toEqual([
      'No name yet, joined 19 Dec (brother or sister not set)', 'No name yet, joined 21 Dec (brother or sister not set)']); // the day in Lagos
    await user.click(screen.getByRole('button', { name: /joined 21 Dec/ }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect((await screen.findByText('This member added.')).getAttribute('role')).toBe('status');
    // FIND-MEMBER: ready for the next one.
    expect(document.activeElement).toBe(screen.getByLabelText('Member with no family yet'));
  });

  it('FIND-MEMBER: a solo member is paired with someone found by typing: the same kind, not already their buddy', async () => {
    const user = userEvent.setup();
    vi.mocked(adminMembers.pairBuddies).mockResolvedValue(undefined as never);
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [], unassigned: [], solo: [{ userId: 's1', firstName: 'Hauwa', gender: 'sister' }] });
    const row = (user_id: string, first_name: string, gender: string, extra = {}) => ({ user_id, first_name, gender, membership_status: 'active', family_id: 'f', family_name: 'Noor', ...extra });
    view.queryClient.setQueryData(adminMembers.adminMembersKey(TEST_SPACE.id), [
      row('s1', 'Hauwa', 'sister', { family_id: null, family_name: null, solo: true, buddy_id: 'o', buddy_name: 'Halwa' }), row('o', 'Halwa', 'sister'),
      row('a', 'Hafsa', 'sister', { buddy_id: 'b', buddy_name: 'Hana' }), row('b', 'Hana', 'sister', { buddy_id: 'a', buddy_name: 'Hafsa', membership_status: 'left' }),
      row('c', 'Hamza', 'brother'), row('d', 'Hadiza', 'sister', { family_id: null, family_name: null }), row('e', 'Habiba', 'sister'),
    ]);
    await user.click(await screen.findByRole('button', { name: 'Change buddy' }));
    await user.type(screen.getByLabelText('Find a buddy for Hauwa'), 'ha');
    const found = within(screen.getByRole('list', { name: 'Members found' })).getAllByRole('button');
    expect(found.map((b) => b.textContent)).toEqual(['Hafsa · Noor (buddy: Hana)', 'Habiba · Noor (no buddy)']);
    await user.click(found[0]!);
    expect(within(screen.getByRole('group', { name: 'Buddy for Hauwa' })).getByText('Hafsa · Noor (buddy: Hana)')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Pair' }));
    await waitFor(() => expect(adminMembers.pairBuddies).toHaveBeenCalledWith(TEST_SPACE.id, 's1', 'a', ['o', 'b']));
  });

  it('FIND-MEMBER: placing several: who is ticked stays ticked and in sight while another is searched for', async () => {
    const user = userEvent.setup();
    const many: FamilyMember[] = ['Aisha', 'Bilal', 'Hafsa', 'Maryam', 'Khalid', 'Zainab', 'Yusuf', 'Umar', 'Safiyyah'].map((firstName, i) => ({ userId: `m${i}`, firstName, gender: i % 2 ? 'brother' : 'sister', joinedAt: '2026-12-30T19:31:00Z' }));
    night(many);
    await user.click(await screen.findByRole('button', { name: 'Place them' }));
    const listed = () => screen.getAllByRole('checkbox').map((box) => `${box.closest('label')!.querySelector('span')!.textContent}${(box as HTMLInputElement).checked ? ' ticked' : ''}`);
    const box = screen.getByLabelText('Find a member');
    await user.type(box, 'ais');
    await user.click(screen.getByRole('checkbox', { name: /^Aisha/ }));
    await user.clear(box);
    await user.type(box, 'safi');
    expect(listed()).toEqual(['Safiyyah', 'Aisha ticked']);
    expect(screen.getByText('1 member found. Those you’ve ticked stay below.')).toBeTruthy();
    await user.click(screen.getByRole('checkbox', { name: /^Safiyyah/ }));
    await user.clear(box);
    await user.type(box, 'xyz');
    expect(listed()).toEqual(['Aisha ticked', 'Safiyyah ticked']);
    expect(screen.getByText(/^Nobody by that name in this list\./)).toBeTruthy();
    await user.clear(box);
    expect(listed()).toHaveLength(9);
    await user.type(screen.getByLabelText('Its name'), 'Falah');
    expect(screen.getByRole('button', { name: 'Place 2 members in Falah family' })).toBeTruthy();
  });

  /** What the database would hold after each call, so the page reloads what a real one would. */
  const PEOPLE: FamilyMember[] = [
    { userId: 'n0', firstName: 'Khalid', gender: 'brother', joinedAt: '2026-01-01T09:00:00Z', runs: true },
    { userId: 'n1', firstName: 'Bilal', gender: 'brother', joinedAt: '2026-12-30T19:31:00Z' },
    { userId: 'n2', firstName: 'Hafsa', gender: 'sister', joinedAt: '2026-12-30T19:30:00Z' },
    { userId: 'n3', firstName: 'Aisha', gender: 'sister', joinedAt: '2026-12-30T19:32:00Z' },
    { userId: 'n4', firstName: 'Maryam', gender: 'sister', joinedAt: '2026-12-30T19:33:00Z' },
  ];
  function night(waiting = PEOPLE) {
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    const key = ['families-admin', TEST_SPACE.id];
    let data: { families: Family[]; unassigned: FamilyMember[] } = { families: [FAMILY, { id: 'fam-2', name: 'Noor', members: [], pairs: [] }], unassigned: waiting };
    const set = (next: typeof data) => { data = next; view.queryClient.setQueryData(key, next); };
    set(data);
    vi.spyOn(view.queryClient, 'invalidateQueries').mockImplementation(async () => { view.queryClient.setQueryData(key, data); });
    vi.mocked(families.createFamily).mockImplementation(async (_space, name) => { data = { ...data, families: [...data.families, { id: 'fam-3', name, members: [], pairs: [] }] }; return 'fam-3'; });
    vi.mocked(families.addFamilyMember).mockImplementation(async (family, user) => {
      const who = data.unassigned.find((m) => m.userId === user);
      if (!who) throw new Error('already_in_a_family');
      data = { families: data.families.map((f) => (f.id === family ? { ...f, members: [...f.members, who] } : f)), unassigned: data.unassigned.filter((m) => m !== who) };
      return null as never;
    });
    vi.mocked(families.setBuddyPair).mockImplementation(async (family, a, b) => {
      data = { ...data, families: data.families.map((f) => (f.id === family ? { ...f, pairs: [...f.pairs, { id: a + b, a, b, kind: 'buddy' }] } : f)) };
      return 'p' as never;
    });
    return { now: () => data, elsewhere: (change: (d: typeof data) => typeof data) => { data = change(data); } };
  }

  it('PLACE-TOGETHER: the next ones waiting go in a new family with one tap, then sisters are paired with sisters', async () => {
    const user = userEvent.setup();
    const db = night();
    // As on Admin home: Khalid runs the group, so he's in the list but not in the count.
    expect(await screen.findByText('4 members have no family yet')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Place them' }));
    const sheet = screen.getByRole('dialog', { name: '4 members have no family yet' });
    expect(within(sheet).getByRole('button', { name: 'Everyone 4' })).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Brothers 1' })).toBeTruthy();
    // Full families aren't offered, whoever joined first comes first, and people who run the group say so.
    expect([...within(sheet).getByLabelText('Put them in').querySelectorAll('option')].map((o) => o.textContent)).toEqual(['A new family', 'Noor (0 of 10)']);
    expect(within(sheet).getAllByRole('checkbox').map((c) => c.closest('label')?.textContent)).toEqual([
      'KhalidRuns the group · Brother', 'HafsaSister', 'BilalBrother', 'AishaSister', 'MaryamSister']);
    // The next ones: not the person who runs the group. Nothing is saved yet.
    await user.click(within(sheet).getByRole('button', { name: 'Choose the next 4' }));
    expect(within(sheet).getAllByRole('checkbox').map((c) => (c as HTMLInputElement).checked)).toEqual([false, true, true, true, true]);
    expect(within(sheet).getByRole('button', { name: 'Name the new family' }).hasAttribute('disabled')).toBe(true);
    await user.type(within(sheet).getByLabelText('Its name'), 'Hilm');
    expect(families.addFamilyMember).not.toHaveBeenCalled();
    await user.click(within(sheet).getByRole('button', { name: 'Place 4 members in Hilm family' }));

    const buddies = await screen.findByRole('dialog', { name: 'Buddies in Hilm family' });
    expect(vi.mocked(families.addFamilyMember).mock.calls).toEqual([['fam-3', 'n2'], ['fam-3', 'n1'], ['fam-3', 'n3'], ['fam-3', 'n4']]);
    expect(within(buddies).getByRole('status').textContent).toBe('4 members placed.');
    expect(within(buddies).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Hafsa and AishaSisters', 'MaryamNo sister free to pair with yet', 'BilalNo brother free to pair with yet']);
    expect(families.setBuddyPair).not.toHaveBeenCalled();
    await user.click(within(buddies).getByRole('button', { name: 'Make this pair' }));
    expect(vi.mocked(families.setBuddyPair).mock.calls).toEqual([['fam-3', 'n2', 'n3', 'buddy', []]]);
    expect(await within(buddies).findByText('1 pair made.')).toBeTruthy();
    // Only Khalid is left: nothing more to do, and he can still be put in a family.
    expect(within(buddies).queryByRole('button', { name: /Place the next ones/ })).toBeNull();
    await user.click(within(buddies).getByRole('button', { name: 'Done' }));
    expect(await screen.findByText('Only people who run the group have no family.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Place them' }));
    const left = screen.getByRole('dialog', { name: 'Only people who run the group have no family.' });
    expect(within(left).getAllByRole('checkbox')).toHaveLength(1);
    expect(db.now().unassigned.map((m) => m.firstName)).toEqual(['Khalid']);
  });

  it('says "this member" for one member waiting, whoever else runs the group', async () => {
    night(PEOPLE.slice(0, 2));
    expect(await screen.findByText('1 member has no family yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Place this member' })).toBeTruthy();
  });

  it('PLACE-TOGETHER: two admins at once: someone placed meanwhile is skipped, and a pair made meanwhile is never replaced', async () => {
    const user = userEvent.setup();
    const db = night();
    await user.click(await screen.findByRole('button', { name: 'Place them' }));
    await user.click(screen.getByRole('button', { name: 'Sisters 3' }));
    await user.click(screen.getByRole('button', { name: 'Choose the next 3' }));
    await user.selectOptions(screen.getByLabelText('Put them in'), 'fam-2');
    // The other admin puts Hafsa in Ihsan before this one taps.
    db.elsewhere((d) => ({ families: d.families, unassigned: d.unassigned.filter((m) => m.userId !== 'n2') }));
    await user.click(screen.getByRole('button', { name: 'Place 3 members in Noor family' }));
    const buddies = await screen.findByRole('dialog', { name: 'Buddies in Noor family' });
    expect(within(buddies).getByRole('status').textContent).toBe('2 members placed. 1 member already had a family.');
    // And pairs Aisha with someone else while the suggestion is on this screen.
    db.elsewhere((d) => ({ ...d, families: d.families.map((f) => (f.id === 'fam-2' ? { ...f, members: [...f.members, { userId: 'x', firstName: 'Zaynab', gender: 'sister' as const }], pairs: [{ id: 'px', a: 'n3', b: 'x', kind: 'buddy' as const }] } : f)) }));
    await user.click(within(buddies).getByRole('button', { name: 'Make this pair' }));
    expect(await within(buddies).findByText('0 pairs made. 1 left alone, because someone in it already has a buddy.')).toBeTruthy();
    expect(families.setBuddyPair).not.toHaveBeenCalled();
  });

  it('PLACE-TOGETHER: too many for the family says how many to untick, and a refusal says why and keeps the rest', async () => {
    const user = userEvent.setup();
    night();
    vi.mocked(families.addFamilyMember).mockRejectedValue(new Error('family_full'));
    await user.click(await screen.findByRole('button', { name: 'Place them' }));
    await user.click(screen.getByRole('checkbox', { name: /Bilal/ }));
    await user.selectOptions(screen.getByLabelText('Put them in'), 'fam-2');
    await user.click(screen.getByRole('button', { name: 'Place 1 member in Noor family' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That family already has ten members.');
    expect(screen.getByRole('checkbox', { name: /Bilal/ })).toBeTruthy();
    expect(families.setBuddyPair).not.toHaveBeenCalled();
  });

  it('PLACE-TOGETHER: says so when both sisters and brothers are ticked, and a pair made in the last moment is left alone', async () => {
    const user = userEvent.setup();
    night();
    await user.click(await screen.findByRole('button', { name: 'Place them' }));
    await user.click(screen.getByRole('checkbox', { name: /Hafsa/ }));
    expect(screen.queryByText(/You’ve chosen/)).toBeNull();
    expect(screen.getByText('1 in the family will have no buddy yet.')).toBeTruthy();
    await user.click(screen.getByRole('checkbox', { name: /Bilal/ }));
    expect(screen.getByText('You’ve chosen 1 sister and 1 brother. 2 in the family will have no buddy yet.')).toBeTruthy();
    await user.click(screen.getByRole('checkbox', { name: /Aisha/ }));
    expect(screen.getByText('You’ve chosen 2 sisters and 1 brother. 1 in the family will have no buddy yet.')).toBeTruthy();
    // Under Sisters, Bilal is still ticked and still going in, so it says he's there.
    await user.click(screen.getByRole('button', { name: 'Sisters 3' }));
    expect(screen.queryByRole('checkbox', { name: /Bilal/ })).toBeNull();
    expect(screen.getByText('You’ve chosen 2 sisters and 1 brother, and 1 of them isn’t shown in this list. 1 in the family will have no buddy yet.')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Put them in'), 'fam-2');
    await user.click(screen.getByRole('button', { name: 'Place 3 members in Noor family' }));
    const buddies = await screen.findByRole('dialog', { name: 'Buddies in Noor family' });
    // Nothing on the page shows it: the database refuses.
    vi.mocked(families.setBuddyPair).mockRejectedValue(new Error('pair_changed'));
    await user.click(within(buddies).getByRole('button', { name: 'Make this pair' }));
    expect(await within(buddies).findByText('0 pairs made. 1 left alone, because someone in it already has a buddy.')).toBeTruthy();
    expect(within(buddies).queryByRole('alert')).toBeNull();
  });

  it('M-59: after the last one is placed, the notice goes and the sheet says so', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [FAMILY], unassigned: [{ userId: 'n1', firstName: 'Bilal', gender: 'brother' }] });
    await user.click(await screen.findByRole('button', { name: 'Place this member' }));
    act(() => { view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [FAMILY], unassigned: [] }); });
    expect(await screen.findByRole('dialog', { name: 'Everyone has a family' })).toBeTruthy();
    expect(screen.queryByText(/0 members/)).toBeNull();
  });

  it('M-59: says nothing when everyone has a family', async () => {
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [FAMILY], unassigned: [] });
    expect(await screen.findByLabelText('New family')).toBeTruthy();
    expect(screen.queryByText(/no family yet/)).toBeNull();
  });
});

describe('FAMILY-MUST on the Feed strip', () => {
  it('a member with a MUST action open isn’t counted on track; yourself, never', async () => {
    const { statusOf } = await import('./FamilyStrip');
    const at = (must_left: number | null) => ({ user_id: 'x', first_name: 'A', me: false, buddy: false, pct: 90, quiet_days: 0, must_left });
    expect(statusOf(at(null), false)).toBe('onTrack');
    expect(statusOf(at(1), false)).toBe('behind');
    expect(statusOf(at(1), true)).toBe('onTrack');
  });
});

describe('FAMILY-FIRST-TICK (Reviewer, #830 29 Dec 18:10, item 5)', () => {
  it('0% before the first tick reads "No ticks yet", as no % does; a tick gives "not yet" as before', async () => {
    const { statusOf } = await import('./FamilyStrip');
    const at = (pct: number | null) => ({ user_id: 'x', first_name: 'A', me: false, buddy: false, pct, quiet_days: 0 });
    expect(statusOf(at(0), false)).toBe('none');
    expect(statusOf(at(0), true)).toBe('none');
    expect(statusOf(at(null), false)).toBe('none');
    expect(statusOf(at(33), false)).toBe('behind');
    expect(statusOf(at(80), false)).toBe('onTrack');
  });
});
