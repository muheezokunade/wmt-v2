import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bagStore, contributionLine, isSoldOut, liveStore, MOST_OF_ONE, priceBag, sharesLine, storeMessage, type Catalogue, type Product } from './store';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: () => ({ rpc }) }));

const product = (id: string, over: Partial<Product> = {}): Product => ({
  id, slug: id, name: id, type: 'tote', collection: null, description: '', price_kobo: 800000, drop_at: null, limited: false,
  contribution: { basis: 'revenue', value: null }, variants: [{ id: `${id}-1`, colour: 'Ivory', hex: '#fff', size: null, stock: 3 }], bundle_of: [], ...over,
});
const tote = product('tote');
const tee = product('tee', { type: 'tee', price_kobo: 1500000, variants: [{ id: 'tee-m', colour: 'Ivory', hex: '#fff', size: 'M', stock: 1 }, { id: 'tee-l', colour: 'Ivory', hex: '#fff', size: 'L', stock: 0 }] });
const set = product('set', { type: 'bundle', price_kobo: 2000000, variants: [], bundle_of: [{ product_id: 'tote', quantity: 1 }, { product_id: 'tee', quantity: 1 }] });
const shop = (...products: Product[]): Catalogue => ({ open: true, products, delivery: [] });

beforeEach(() => { localStorage.clear(); bagStore.reload(); });
afterEach(() => rpc.mockReset());

describe('G-05b: the bag against today’s catalogue', () => {
  it('adds up from the catalogue, never from the bag', () => {
    const bag = priceBag([{ product_id: 'tote', variant_ids: ['tote-1'], quantity: 2 }, { product_id: 'set', variant_ids: ['tote-1', 'tee-m'], quantity: 1 }], shop(tote, tee, set));
    expect([bag.items_kobo, bag.ready]).toEqual([3600000, true]);
    expect(bag.lines[1]!.detail).toBe('tote: Ivory · tee: Ivory, M');
  });

  it.each([
    ['a product that’s gone', { product_id: 'cap', variant_ids: ['x'], quantity: 1 }, 'isn’t in the store'],
    ['a choice that’s gone', { product_id: 'tote', variant_ids: ['old'], quantity: 1 }, 'isn’t sold any more'],
    ['a size that’s sold out', { product_id: 'tee', variant_ids: ['tee-l'], quantity: 1 }, 'sold out'],
    ['more than are left', { product_id: 'tote', variant_ids: ['tote-1'], quantity: 4 }, 'Only 3 left'],
    ['a bundle missing a choice', { product_id: 'set', variant_ids: ['tote-1'], quantity: 1 }, 'isn’t sold any more'],
  ])('stops at %s', (_, line, why) => {
    const bag = priceBag([line], shop(tote, tee, set));
    expect(bag.ready).toBe(false);
    expect(bag.lines[0]!.problem).toContain(why);
  });

  it('counts the same item across two lines: one tee left, in a bundle and on its own', () => {
    const bag = priceBag([{ product_id: 'tee', variant_ids: ['tee-m'], quantity: 1 }, { product_id: 'set', variant_ids: ['tote-1', 'tee-m'], quantity: 1 }], shop(tote, tee, set));
    expect(bag.lines.map((l) => l.problem)).toEqual(['Only 1 left.', 'Only 1 left.']);
  });

  it('a product that isn’t out yet can’t be paid for', () => {
    const bag = priceBag([{ product_id: 'tote', variant_ids: ['tote-1'], quantity: 1 }], shop({ ...tote, drop_at: new Date(Date.now() + 60_000).toISOString() }));
    expect(bag.lines[0]!.problem).toBe('This isn’t out yet.');
  });

  it('a bundle is sold out when any item in it is, or is hidden', () => {
    expect(isSoldOut(set, [tote, tee, set])).toBe(false);
    expect(isSoldOut(set, [tote, set])).toBe(true);
    expect(isSoldOut({ ...set, bundle_of: [{ product_id: 'tee', quantity: 2 }] }, [tote, tee, set])).toBe(true);
  });
});

describe('G-05b: what it says about Educate an Orphan', () => {
  it.each([
    [{ basis: 'revenue', value: null }, 'Part of every purchase supports Educate an Orphan.'],
    [{ basis: 'profit', value: 0 }, 'Part of every purchase supports Educate an Orphan.'],
    [{ basis: 'revenue', value: 10 }, '10% of the price supports Educate an Orphan.'],
    [{ basis: 'profit', value: 25 }, '25% of WMT’s profit on this supports Educate an Orphan.'],
    [{ basis: 'fixed', value: 50000 }, '₦500 from each one supports Educate an Orphan.'],
  ] as const)('%o', (contribution, line) => expect(contributionLine(contribution)).toBe(line));
  it.each([
    [[], 'Part of every purchase supports Educate an Orphan.'],
    [[{ basis: 'revenue', value: 10 }, { basis: 'revenue', value: 10 }], '10% of the price supports Educate an Orphan.'],
    [[{ basis: 'revenue', value: 25 }, { basis: 'revenue', value: 10 }], 'From 10% to 25% of the price supports Educate an Orphan.'],
    [[{ basis: 'profit', value: 25 }, { basis: 'profit', value: 50 }], 'From 25% to 50% of WMT’s profit on each one supports Educate an Orphan.'],
    [[{ basis: 'fixed', value: 50000 }, { basis: 'fixed', value: 100000 }], 'From ₦500 to ₦1,000 from each one supports Educate an Orphan.'],
    [[{ basis: 'fixed', value: 50000 }, { basis: 'revenue', value: 10 }], 'Part of every purchase supports Educate an Orphan. Each product’s page says how much.'],
    // One with no share set: no figure is promised.
    [[{ basis: 'revenue', value: 10 }, { basis: 'revenue', value: null }], 'Part of every purchase supports Educate an Orphan.'],
  ] as const)('N-146: for the whole shop, %o', (shares, line) => expect(sharesLine([...shares])).toBe(line));
});

describe('G-05b: the bag on this device', () => {
  const line = { product_id: 'tote', variant_ids: ['tote-1'], quantity: 1 };
  it('is there after a reload, adds up the same choice, and stops at the most of one', () => {
    bagStore.add(line); bagStore.add(line);
    bagStore.reload();
    expect(bagStore.read()).toEqual([{ ...line, quantity: 2 }]);
    bagStore.setQuantity(line, 99);
    expect(bagStore.read()[0]!.quantity).toBe(MOST_OF_ONE);
    bagStore.setQuantity(line, 0);
    expect(bagStore.read()).toEqual([]);
  });
  it('ignores anything that isn’t a bag', () => {
    for (const bad of ['{', '{}', 'null', '[{"product_id":1}]', '[{"product_id":"a","variant_ids":["b"],"quantity":-1}]']) {
      localStorage.setItem('wmt.store.bag', bad); bagStore.reload();
      expect(bagStore.read()).toEqual([]);
    }
  });
});

describe('G-05b: the real store', () => {
  it('isn’t open while the database doesn’t have it', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
    expect(await liveStore.catalogue()).toEqual({ open: false, products: [], delivery: [] });
  });
  it('but any other failure is a failure, not "closed"', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '500', message: 'down' } });
    await expect(liveStore.catalogue()).rejects.toMatchObject({ message: 'down' });
  });
  it('says nothing was charged when paying is refused', () => {
    expect(storeMessage(new Error('sold_out'))).toContain('Nothing was charged');
    expect(storeMessage(new Error('anything else'))).toContain('Nothing was charged');
  });
});
