import { afterEach, describe, expect, it, vi } from 'vitest';

// JOIN-DIRECT (#27, 22 Dec): the wish to join is kept on the device; joining maps the database's refusals to plain words.
const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: () => ({ rpc }) }));
const { JOIN_DIRECT_WHY, JoinDirectError, clearJoinIntent, joinOpenSeason, keepJoinIntent, readJoinIntent, sameMailbox } = await import('./joinDirect');
const { keepFriendCode, readFriendCode } = await import('./friendCode');

afterEach(() => { window.localStorage.clear(); rpc.mockReset(); });

describe('JOIN-DIRECT: the wish to join, on this device', () => {
  it('is kept for a week, then forgotten', () => {
    keepJoinIntent('2027', 1_000);
    expect(readJoinIntent(1_000 + 6 * 86_400_000)).toBe('2027');
    expect(readJoinIntent(1_000 + 8 * 86_400_000)).toBeNull();
    expect(window.localStorage.getItem('wmt.join-intent')).toBeNull();
  });
  it('can be cleared, and anything else kept there is ignored', () => {
    keepJoinIntent();
    clearJoinIntent();
    expect(readJoinIntent()).toBeNull();
    window.localStorage.setItem('wmt.join-intent', JSON.stringify({ season: 'drop table', at: Date.now() }));
    expect(readJoinIntent()).toBeNull();
  });
});

describe('JOIN-DIRECT: joining', () => {
  it('joins the open season, passing a friend’s code once, and forgets both', async () => {
    rpc.mockResolvedValue({ data: 'space-1', error: null, status: 200 });
    keepFriendCode('?friend=K7MQ2RXA');
    keepJoinIntent();
    expect(await joinOpenSeason()).toBe('space-1');
    expect(rpc).toHaveBeenCalledWith('join_open_season', { p_season: '2027', p_friend: 'K7MQ2RXA' });
    expect(readFriendCode()).toBeNull();
    expect(readJoinIntent()).toBeNull();
  });
  it.each(['season_unavailable', 'place_needed', 'removed', 'deactivated', 'deletion_requested'] as const)('says why when the database refuses: %s', async (reason) => {
    rpc.mockResolvedValue({ data: null, error: { message: reason }, status: 400 });
    keepJoinIntent();
    const failure = await joinOpenSeason().catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(JoinDirectError);
    expect((failure as InstanceType<typeof JoinDirectError>).reason).toBe(reason);
    expect(JOIN_DIRECT_WHY[reason]).toBeTruthy();
    // A refusal keeps the wish, so saving the place and coming back still joins.
    expect(readJoinIntent()).toBe('2027');
  });
});

describe('one mailbox, two spellings', () => {
  it('Gmail ignores dots and capitals, and googlemail.com is gmail.com; nobody else’s dots are ignored', () => {
    expect(sameMailbox('Amina.Bello@gmail.com', 'aminabello@googlemail.com ')).toBe(true);
    expect(sameMailbox('aminabello@gmail.com', 'amina.belo@gmail.com')).toBe(false);
    expect(sameMailbox('amina.bello@yahoo.com', 'aminabello@yahoo.com')).toBe(false);
    expect(sameMailbox('Amina@example.test', 'amina@example.test')).toBe(true);
  });
});
