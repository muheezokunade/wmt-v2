import { StoreError, type AdminOrder, type AdminProduct, type AdminStore, type Catalogue, type Order, type StoreApi } from '../../lib/store';

/**
 * G-05b: a made-up store that lives in the page. Every name and price is a placeholder: the real ones are Muheez's.
 * /dev/store and /dev/you/store-admin. ?empty, ?closed, ?offline; ?refuse: paying is refused as sold out; ?shut: the
 * buyer closes Paystack; ?slow: the payment stays "checking".
 */
const COLOURS = { Ivory: '#efe6d3', 'Dark green': '#1f5a4c', Charcoal: '#3d4146' } as const;
type Colour = keyof typeof COLOURS;
const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

export function makeStore(params: URLSearchParams): StoreApi {
  const has = (name: string) => params.has(name);
  const variants = (id: string, colours: Colour[], sizes: Array<string | null>, stock: (c: Colour, s: string | null) => number = () => 12) =>
    colours.flatMap((colour) => sizes.map((size) => ({ id: `${id}-${colour}-${size ?? 'one'}`, colour, hex: COLOURS[colour], size, stock: stock(colour, size) })));
  const product = (id: string, name: string, type: AdminProduct['type'], price: number, over: Partial<AdminProduct> = {}): AdminProduct => ({
    id, slug: id, name, type, price_kobo: price * 100, collection: 'First collection', description: 'Placeholder text. The real description goes here.', drop_at: null, limited: false,
    contribution: { basis: 'revenue', value: null }, variants: [], bundle_of: [], shown: true, ...over,
  });
  let products: AdminProduct[] = has('empty') ? [] : [
    product('sample-tote', 'Sample tote', 'tote', 8000, { variants: variants('tote', ['Ivory', 'Dark green'], [null], (c) => (c === 'Ivory' ? 3 : 20)) }),
    product('sample-tee', 'Sample tee', 'tee', 15000, {
      variants: variants('tee', ['Ivory', 'Charcoal'], ['S', 'M', 'L', 'XL'], (c, z) => (c === 'Charcoal' && z === 'M' ? 0 : 9)), contribution: { basis: 'revenue', value: 10 },
    }),
    product('sample-hat', 'Sample bucket hat', 'bucket_hat', 12000, { variants: variants('hat', ['Charcoal'], [null], () => 0) }),
    product('sample-bottle', 'Sample bottle', 'bottle', 14000, { collection: null, variants: variants('bottle', ['Dark green', 'Ivory'], [null]), contribution: { basis: 'fixed', value: 100000 } }),
    product('sample-set', 'Sample tote and tee set', 'bundle', 20000, { bundle_of: [{ product_id: 'sample-tote', quantity: 1 }, { product_id: 'sample-tee', quantity: 1 }], contribution: { basis: 'profit', value: 25 } }),
    product('sample-tumbler', 'Sample tumbler', 'tumbler', 18000, { collection: 'Second collection', drop_at: day(9), limited: true, variants: variants('tumbler', ['Charcoal'], [null]) }),
    product('hidden-tee', 'Sample tee, not ready', 'tee', 15000, { shown: false, variants: variants('hidden', ['Ivory'], ['M'], () => 0) }),
  ];
  const order = (code: string, status: Order['status'], over: Partial<AdminOrder> = {}): AdminOrder => ({
    id: code, code, status, placed_at: day(-1), items: [{ name: 'Sample tote', detail: 'Ivory', quantity: 2, price_kobo: 800000 }, { name: 'Sample tee', detail: 'Charcoal, L', quantity: 1, price_kobo: 1500000 }],
    delivery_name: 'Delivery in Lagos', delivery_kobo: 300000, total_kobo: 3400000, contribution_kobo: null, note: null,
    buyer: { name: 'Sample Buyer', email: 'buyer@example.test', phone: '0800 000 0000', address: '5 Sample Street, Ikeja' }, ...over,
  });
  const delivery = [{ id: 'pickup', name: 'Pick up from WMT', price_kobo: 0, needs_address: false }, { id: 'lagos', name: 'Delivery in Lagos', price_kobo: 300000, needs_address: true }];
  let orders: AdminOrder[] = [
    order('SAMPLE-PAID', 'paid'), order('SAMPLE-SENT', 'sent', { contribution_kobo: 150000, items: [{ name: 'Sample tote and tee set', detail: 'Sample tote: Ivory · Sample tee: Ivory, M', quantity: 1, price_kobo: 2000000 }], delivery_name: 'Pick up from WMT', delivery_kobo: 0, total_kobo: 2000000 }),
    order('SAMPLE-DONE', 'delivered', { placed_at: day(-20) }), order('SAMPLE-REFUNDED', 'refunded', { placed_at: day(-30), buyer: null }), order('SAMPLE-CHECKING', 'pending'),
  ];
  const online = () => { if (has('offline')) throw new Error('Synthetic: no connection'); };
  return {
    async catalogue(): Promise<Catalogue> {
      online();
      return has('closed') ? { open: false, products: [], delivery: [] } : {
        open: true, products: products.filter((p) => p.shown),
        delivery,
      };
    },
    async buy() {
      online();
      if (has('refuse')) throw new StoreError('sold_out');
      return { code: has('slow') ? 'SAMPLE-CHECKING' : 'SAMPLE-PAID', result: has('shut') ? 'closed' : 'paid' };
    },
    async order(code) {
      online();
      const found = orders.find((o) => o.code === code);
      if (!found) return null;
      const { code: c, status, placed_at, items, delivery_name, delivery_kobo, total_kobo, contribution_kobo } = found;
      return { code: c, status, placed_at, items, delivery_name, delivery_kobo, total_kobo, contribution_kobo };
    },
    async admin(): Promise<AdminStore> {
      online();
      return {
        open: !has('closed'), products, delivery, orders: has('empty') ? [] : orders,
        contributed: has('empty') ? { total_kobo: 0, undecided: 0, quarters: [] }
          : { total_kobo: 4250000, undecided: 3, quarters: [{ quarter: 'Jan to Mar', sales_kobo: 31200000, contributed_kobo: 3120000 }, { quarter: 'Oct to Dec', sales_kobo: 11300000, contributed_kobo: 1130000 }] },
      };
    },
    async saveProduct(_space, next, isNew) {
      products = isNew ? [...products, { ...next, id: next.slug }] : products.map((p) => (p.id === next.id ? next : p));
    },
    async moveOrder(id, status) { orders = orders.map((o) => (o.id === id ? { ...o, status } : o)); },
  };
}
