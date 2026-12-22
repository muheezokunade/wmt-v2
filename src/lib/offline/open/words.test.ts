import { describe, expect, it } from 'vitest';
import type { RefusedReason } from '../types';
import type { RefusedItem, WaitingItem } from './box';
import { itemName, lineFor, unsentText, unsentTitle, whenText, whyText, type LineNow } from './words';

const at = (iso: string) => Date.parse(iso);
const NOW = at('2026-12-22T15:00:00Z'); // 4:00pm in Lagos
const item = (over: Partial<WaitingItem> = {}): WaitingItem => ({ id: 'i', kind: 'tick', day: '2026-12-22', title: 'Walk 6,000 steps', madeAt: NOW, onPhone: true, ...over });
const no = (reason: string): RefusedItem => ({ ...item(), reason });
const line = (over: Partial<LineNow> & { waiting?: WaitingItem[]; refused?: RefusedItem[]; mine?: number }) => lineFor({
  offline: true, updatedAt: at('2026-12-22T08:40:00Z'), behind: false, day: '2026-12-22', now: NOW, timeZone: 'Africa/Lagos', ...over,
  box: { waiting: over.waiting ?? [], refused: over.refused ?? [], unclaimed: Array.from({ length: over.mine ?? 0 }, (_, i) => ({ id: `${i}`, spaceId: 's', day: '2026-12-20' })) },
})?.text ?? null;

describe('OFFLINE-3: the one quiet line', () => {
  it('says nothing when there is nothing to say', () => expect(line({ offline: false })).toBeNull());
  it('offline, nothing waiting', () => expect(line({})).toBe('You’re offline. Last updated 9:40am.'));
  it('offline, three waiting', () => expect(line({ waiting: [item(), item(), item()] })).toBe('Saved on this phone. 3 waiting to send. Last updated 9:40am.'));
  it('something refused comes first, and never more than two things', () =>
    expect(line({ refused: [no('day_locked')], waiting: [item()] })).toBe('1 wasn’t saved. 1 waiting to send.'));
  it('never says "saved on this phone" when one of them is not', () => {
    const text = line({ waiting: [item(), item({ onPhone: false })] })!;
    expect(text).toContain('1 isn’t saved on this phone. Keep WMT open until it’s sent.');
    expect(text).not.toContain('Saved on this phone');
  });
  it('the next morning, says whose day is on the screen', () =>
    expect(line({ now: at('2026-12-23T06:00:00Z') })).toBe('This is Tue 22 Dec. Today’s actions come when you’re back online.'));
  it('and still says so with something refused and something waiting', () =>
    expect(line({ now: at('2026-12-23T06:00:00Z'), refused: [no('day_locked')], waiting: [item()] })).toBe('1 wasn’t saved. This is Tue 22 Dec. Today’s actions come when you’re back online.'));
  it('late the same evening it is still today, on her own clock', () => {
    expect(line({ now: at('2026-12-22T22:30:00Z') })).toBe('You’re offline. Last updated 9:40am.');
    expect(line({ now: at('2026-12-22T23:30:00Z') })).toContain('This is Tue 22 Dec.');
  });
  it('connected but behind, says how old it is', () => expect(line({ offline: false, behind: true })).toBe('Last updated 9:40am. Connecting…'));
  it('asks about an entry nobody has claimed, without its text', () => expect(line({ offline: false, mine: 1 })).toBe('A journal entry on this phone: is it yours?'));
});

describe('OFFLINE-3: the words', () => {
  it('when', () => {
    expect(whenText(at('2026-12-21T20:40:00Z'), NOW, 'Africa/Lagos')).toBe('yesterday, 9:40pm');
    expect(whenText(at('2026-12-19T20:40:00Z'), NOW, 'Africa/Lagos')).toBe('Sat 19 Dec, 9:40pm');
  });
  it('every reason the store can give has its own words', () => {
    const all: Record<RefusedReason, true> = {
      day_locked: true, day_not_started: true, task_not_on_day: true, ticking_blocked: true, space_paused: true, not_allowed: true, day_out_of_range: true, wrong_file: true, too_old: true, replaced: true,
    };
    const said = Object.keys(all).map((r) => whyText(no(r)));
    expect(new Set(said).size).toBe(said.length);
    expect(said).not.toContain(whyText(no('something_new')));
  });
  it('never says Space, and never what she wrote', () => {
    const everything = [
      ...['day_locked', 'space_paused', 'not_allowed', 'x'].map((r) => whyText(no(r))), itemName(item({ kind: 'entry', title: null })), itemName(item({ title: null })),
      line({ refused: [no('x')] }), line({ waiting: [item()] }), line({ mine: 2 }), unsentTitle(1), unsentTitle(3), unsentText(1, true), unsentText(3, false),
    ].join(' ');
    expect(everything).not.toMatch(/\bspaces?\b/i);
    expect(itemName(item({ kind: 'entry', title: null }))).toBe('Your journal entry');
  });
  it('the sign-out warning', () => {
    expect(unsentTitle(3)).toBe('3 things haven’t been sent');
    expect(unsentText(3, true)).toBe('They’re only on this phone. Connect to the internet and WMT sends them first. If you sign out now, they’re lost.');
    expect(unsentText(1, false)).toBe('It’s only on this phone. We couldn’t send it just now. If you sign out now, it’s lost.');
  });
});
