// @vitest-environment node
// MT-08: which addresses belong to a Space. The reserved names live in the app and the database; this fails when they differ.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allowedOrigin as quranOrigin } from '../../workers/quran/src/index';
import { handle as files } from '../../workers/files/src/handler';
import { allowedOrigin as paymentsOrigin } from '../../workers/payments/src/checkout';
import { isSpaceOrigin, RESERVED_SLUGS, spaceSlugFromHost } from './spaceHost';
import { addressSlug, spaceForAddress, type MySpace } from './spaces';

describe('a Space’s own address', () => {
  it.each([
    ['noor.wemovetomorrow.com', 'noor'], ['NOOR.WeMoveTomorrow.com', 'noor'], ['noor.wemovetomorrow.com.', 'noor'], ['wmt.wemovetomorrow.com', 'wmt'],
    ['lagos-brothers-2027.wemovetomorrow.com', 'lagos-brothers-2027'],
  ])('%s is %s', (host, slug) => expect(spaceSlugFromHost(host)).toBe(slug));

  it.each([
    'wemovetomorrow.com', 'app.wemovetomorrow.com', 'www.wemovetomorrow.com', 'api.wemovetomorrow.com', 'staging.wemovetomorrow.com', 'localhost', '127.0.0.1',
    'wmt-v2.pages.dev', 'noor.wmt-v2.pages.dev', 'noor.wemovetomorrow.com.evil.test', 'evilwemovetomorrow.com', 'noor.evilwemovetomorrow.com',
    'a.b.wemovetomorrow.com', '-noor.wemovetomorrow.com', 'noor-.wemovetomorrow.com', 'no.wemovetomorrow.com', 'xn--nor-8na.wemovetomorrow.com',
    'n'.repeat(41) + '.wemovetomorrow.com', '.wemovetomorrow.com', '',
  ])('%s is no Space’s', (host) => expect(spaceSlugFromHost(host)).toBeNull());

  it('every reserved name is refused, and is one a Space could otherwise have asked for', () => {
    expect(new Set(RESERVED_SLUGS).size).toBe(RESERVED_SLUGS.length);
    for (const name of RESERVED_SLUGS) expect(spaceSlugFromHost(`${name}.wemovetomorrow.com`)).toBeNull();
  });

  it('the database refuses the same names', () => {
    const dir = join(process.cwd(), 'supabase/migrations');
    const file = readdirSync(dir).sort().reverse().find((name) => readFileSync(join(dir, name), 'utf8').includes('function private.reserved_space_slugs()'))!;
    const sql = readFileSync(join(dir, file), 'utf8');
    const list = sql.slice(sql.indexOf('select array['), sql.indexOf(']\n$$'));
    expect([...list.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1])).toEqual([...RESERVED_SLUGS]);
  });
});

describe('which Space opens', () => {
  const spaces: MySpace[] = [{ id: '1', slug: 'wmt', name: 'WMT', role: 'member' }, { id: '2', slug: 'noor', name: 'Noor', role: 'owner' }];
  it('on a Space’s address, that one; never another under its name', () => {
    expect(spaceForAddress(spaces, 'noor', '1')?.id).toBe('2');
    expect(spaceForAddress(spaces, 'someone-elses', '1')).toBeNull();
  });
  it('anywhere else, the one used last, as before', () => {
    expect(spaceForAddress(spaces, null, '2')?.id).toBe('2');
    expect(spaceForAddress(spaces, null, null)?.id).toBe('1');
  });
  it('is off unless the app is built with it', () => {
    expect(addressSlug('noor.wemovetomorrow.com')).toBeNull();
    expect(addressSlug('noor.wemovetomorrow.com', true)).toBe('noor');
    expect(addressSlug('app.wemovetomorrow.com', true)).toBeNull();
  });
});

describe('the Workers', () => {
  const space = 'https://noor.wemovetomorrow.com';
  const bad = ['http://noor.wemovetomorrow.com', 'https://noor.wemovetomorrow.com:8443', 'https://noor.wemovetomorrow.com/', 'https://noor.wemovetomorrow.com.', 'https://api.wemovetomorrow.com',
    'https://noor.wemovetomorrow.com.evil.test', 'https://a@noor.wemovetomorrow.com', 'https://evil.test?.wemovetomorrow.com', 'null', ''];
  it('take only https, with no port or anything after the name', () => {
    expect(isSpaceOrigin(space)).toBe(true);
    for (const origin of bad) expect(isSpaceOrigin(origin), origin).toBe(false);
  });
  it('refuse Space addresses until they are switched on', async () => {
    const payments = { SUPABASE_URL: '', SUPABASE_SERVICE_KEY: '', PAYSTACK_SECRET_KEY: '', ALLOWED_ORIGINS: 'https://app.wemovetomorrow.com' };
    expect(paymentsOrigin(space, payments)).toBeNull();
    expect(paymentsOrigin(space, { ...payments, ALLOW_SPACE_ORIGINS: 'true' })).toBe(space);
    expect(paymentsOrigin('https://app.wemovetomorrow.com', payments)).toBe('https://app.wemovetomorrow.com');
    expect([quranOrigin(space), quranOrigin(space, true), quranOrigin('https://api.wemovetomorrow.com', true)]).toEqual([false, true, false]);
    const ask = async (on?: string) => (await files(new Request('https://files.example.test/v1/files', { method: 'OPTIONS', headers: { Origin: space } }),
      { ALLOWED_ORIGINS: 'https://app.wemovetomorrow.com', ALLOW_SPACE_ORIGINS: on } as never, {} as never)).headers.get('Access-Control-Allow-Origin');
    expect([await ask(), await ask('true')]).toEqual([null, space]);
  });
});

describe('opening another Space from a paused one (MT-05 with MT-08)', () => {
  it('on a Space’s own address, goes to the other Space’s address, never back to this one', async () => {
    const { otherSpaceUrl } = await import('./spaces');
    expect(otherSpaceUrl({ slug: 'noor' }, '/today', true)).toBe('https://noor.wemovetomorrow.com/today');
    expect(otherSpaceUrl({ slug: 'wmt' }, '/today', true)).toBe('https://wmt.wemovetomorrow.com/today');
  });
  it('a name with no address of its own opens on the app’s address', async () => {
    const { otherSpaceUrl } = await import('./spaces');
    expect(otherSpaceUrl({ slug: 'xn--nor-8na' }, '/today', true)).toBe('https://app.wemovetomorrow.com/today');
  });
  it('anywhere else, the same page, as before', async () => {
    const { otherSpaceUrl } = await import('./spaces');
    expect(otherSpaceUrl({ slug: 'noor' }, '/today', false)).toBe('/today');
  });
});
