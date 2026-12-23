import { createContext, useContext, useSyncExternalStore } from 'react';
import { naira, openPopup } from './membership';
import { supabase } from './supabase';

/**
 * G-05b: the WMT merch store (Muheez, 17 Dec), bought with naira through Paystack. Behind the platform flag
 * `merch_store`, off until he opens it; Paystack test mode only until then.
 *   * Anyone can buy, with or without an account. Prices, stock and totals are the server's: the page sends what
 *     was picked and how many, never an amount.
 *   * Buying never gives coins, and coins never buy anything here.
 *   * WMT is the seller. A share goes to Educate an Orphan, a separate organisation; until Muheez sets the share,
 *     the page says only that there is one.
 * The database functions and the Worker path below are Claude 5's side of G-05b (#27, 17 Dec). Until they exist
 * the store says it isn't open.
 */
export const PRODUCT_TYPES = { tote: 'Tote bag', tee: 'Graphic tee', bucket_hat: 'Bucket hat', bottle: 'Bottle', tumbler: 'Tumbler', bundle: 'Bundle' } as const;
export type ProductType = keyof typeof PRODUCT_TYPES;
export type Variant = { id: string; colour: string; hex: string; size: string | null; stock: number };
/** What each sale gives: a share of the price, a share of the profit, or a fixed amount an item. No value: not decided yet. */
export type Contribution = { basis: 'revenue' | 'profit' | 'fixed'; value: number | null };
export type Product = {
  id: string; slug: string; name: string; type: ProductType; collection: string | null; description: string; price_kobo: number;
  drop_at: string | null; limited: boolean; contribution: Contribution; variants: Variant[];
  /** A bundle's items; the buyer picks a colour and size for each. Empty for anything else. */
  bundle_of: Array<{ product_id: string; quantity: number }>;
};
export type DeliveryOption = { id: string; name: string; price_kobo: number; needs_address: boolean };
export type Catalogue = { open: boolean; products: Product[]; delivery: DeliveryOption[] };

/** One line in the bag: a product, the variant picked for each item in it (one, unless it's a bundle), and how many. */
export type BagLine = { product_id: string; variant_ids: string[]; quantity: number };
export type Buyer = { name: string; email: string; phone: string; address: string };
export type OrderStatus = 'pending' | 'paid' | 'packed' | 'sent' | 'delivered' | 'cancelled' | 'refunded';
export type OrderItem = { name: string; detail: string; quantity: number; price_kobo: number };
/** The receipt. Anyone with its link can open it, so it never has the buyer's name, address, phone or email. */
export type Order = {
  code: string; status: OrderStatus; placed_at: string; items: OrderItem[]; delivery_name: string; delivery_kobo: number; total_kobo: number;
  contribution_kobo: number | null;
};

export type AdminOrder = Order & { id: string; buyer: Buyer | null; note: string | null };
export type AdminProduct = Product & { shown: boolean };
export type AdminStore = {
  open: boolean; products: AdminProduct[]; orders: AdminOrder[]; delivery: DeliveryOption[];
  /** Paid orders less refunds, newest quarter first. */
  contributed: { total_kobo: number; undecided: number; quarters: Array<{ quarter: string; sales_kobo: number; contributed_kobo: number }> };
};

export interface StoreApi {
  catalogue(): Promise<Catalogue>;
  /** Starts the payment and opens Paystack. `paid` only means Paystack says so; the receipt waits for the server. */
  buy(lines: BagLine[], deliveryId: string, buyer: Buyer): Promise<{ code: string; result: 'paid' | 'closed' }>;
  order(code: string): Promise<Order | null>;
  admin(spaceId: string): Promise<AdminStore>;
  saveProduct(spaceId: string, product: AdminProduct, isNew: boolean): Promise<void>;
  moveOrder(orderId: string, status: OrderStatus, note: string): Promise<void>;
}

export class StoreError extends Error {
  constructor(readonly reason: string) { super(reason); this.name = 'StoreError'; }
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw error;
  return data as T;
}
/** PostgREST's "no such function": the database doesn't have the store yet. */
const notBuilt = (error: unknown) => (error as { code?: string } | null)?.code === 'PGRST202';

const paymentsUrl = import.meta.env.VITE_PAYMENTS_URL as string | undefined;

export const liveStore: StoreApi = {
  async catalogue() {
    try { return await rpc<Catalogue>('store_catalogue'); } catch (error) {
      if (notBuilt(error)) return { open: false, products: [], delivery: [] };
      throw error;
    }
  },
  async buy(lines, deliveryId, buyer) {
    if (!paymentsUrl) throw new StoreError('unavailable');
    let response: Response;
    try {
      response = await fetch(`${paymentsUrl}/v1/store/checkout`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: lines, delivery_id: deliveryId, buyer }),
      });
    } catch { throw new StoreError('network'); }
    const body = (await response.json().catch(() => ({}))) as { access_code?: string; order_code?: string; error?: string };
    if (!response.ok || !body.access_code || !body.order_code) throw new StoreError(body.error ?? 'server');
    return { code: body.order_code, result: await openPopup(body.access_code) };
  },
  order: (code) => rpc<Order | null>('store_order', { p_code: code }),
  admin: (spaceId) => rpc<AdminStore>('store_admin', { p_space: spaceId }),
  saveProduct: (spaceId, product, isNew) => rpc<void>('save_store_product', { p_space: spaceId, p_id: isNew ? null : product.id, p_product: product }),
  moveOrder: (orderId, status, note) => rpc<void>('move_store_order', { p_order: orderId, p_status: status, p_note: note.trim() || null }),
};

/** Which store the screens talk to, and where its pages are: the real one, or the preview's made-up one. */
export const StoreContext = createContext<{ api: StoreApi; base: string }>({ api: liveStore, base: '/store' });
export const useStore = () => useContext(StoreContext);
export const catalogueKey = ['store-catalogue'] as const;
export const orderKey = (code: string) => ['store-order', code] as const;
export const adminStoreKey = (spaceId: string) => ['admin-store', spaceId] as const;

// Working things out from the catalogue ---------------------------------------------------------------------------

/** The buyer comes for it: an order keeps only its way's name, so its address-or-not is looked up. */
export const isCollected = (order: { delivery_name: string }, delivery: DeliveryOption[]) => delivery.some((d) => d.name === order.delivery_name && !d.needs_address);

export const isDropped = (product: Product, now = Date.now()) => !product.drop_at || Date.parse(product.drop_at) <= now;

/** The items to pick a variant for: each of a bundle's, or the product itself. */
export function parts(product: Product, all: Product[]): Product[] {
  if (product.type !== 'bundle') return [product];
  return product.bundle_of.flatMap(({ product_id, quantity }) => {
    const item = all.find((p) => p.id === product_id);
    return item ? Array.from({ length: quantity }, () => item) : [];
  });
}

/** Nothing left to pick for at least one of its items (a bundle with a missing item counts as gone). */
export function isSoldOut(product: Product, all: Product[]): boolean {
  const wanted = product.type === 'bundle' ? product.bundle_of.reduce((n, b) => n + b.quantity, 0) : 1;
  const items = parts(product, all);
  if (items.length < wanted || !items.length) return true;
  return [...new Set(items)].some((item) => item.variants.reduce((n, v) => n + v.stock, 0) < items.filter((i) => i === item).length);
}

export const variantName = (v: Variant) => [v.colour, v.size].filter(Boolean).join(', ');

export type PricedLine = { line: BagLine; product: Product | null; detail: string; each_kobo: number; problem: string | null };

/** The bag against today's catalogue. A line that can't be bought says why, and stops the checkout until it's changed. */
export function priceBag(bag: BagLine[], catalogue: Catalogue): { lines: PricedLine[]; items_kobo: number; ready: boolean } {
  const wanted = new Map<string, number>();
  for (const line of bag) for (const id of line.variant_ids) wanted.set(id, (wanted.get(id) ?? 0) + line.quantity);
  const lines = bag.map((line): PricedLine => {
    const product = catalogue.products.find((p) => p.id === line.product_id) ?? null;
    if (!product) return { line, product, detail: '', each_kobo: 0, problem: 'This isn’t in the store any more.' };
    const items = parts(product, catalogue.products);
    const picked = line.variant_ids.map((id, i) => items[i]?.variants.find((v) => v.id === id));
    const known = picked.length === items.length && picked.every(Boolean);
    const detail = known ? picked.map((v, i) => (items.length > 1 ? `${items[i]!.name}: ${variantName(v!)}` : variantName(v!))).join(' · ') : '';
    const left = known ? Math.min(...picked.map((v) => v!.stock)) : 0;
    const short = known && picked.some((v) => (wanted.get(v!.id) ?? 0) > v!.stock);
    const problem = !known ? 'This choice isn’t sold any more. Remove it and pick again.'
      : !isDropped(product) ? 'This isn’t out yet.'
      : left < 1 ? 'This has sold out.'
      : short ? `Only ${left} left.` : null;
    return { line, product, detail, each_kobo: product.price_kobo, problem };
  });
  return {
    lines, items_kobo: lines.reduce((sum, l) => sum + (l.product ? l.each_kobo * l.line.quantity : 0), 0),
    ready: lines.length > 0 && lines.every((l) => !l.problem),
  };
}

/** What this sale gives to Educate an Orphan, in words. Until the share is set, only that there is one. */
export function contributionLine({ basis, value }: Contribution): string {
  if (value === null || value <= 0) return 'Part of every purchase supports Educate an Orphan.';
  if (basis === 'fixed') return `${naira(value)} from each one supports Educate an Orphan.`;
  return basis === 'revenue' ? `${value}% of the price supports Educate an Orphan.` : `${value}% of WMT’s profit on this supports Educate an Orphan.`;
}
/** N-146: the line at the top of the shop: the share, the range when they're all set the same way, or where to find it. */
export function sharesLine(shares: Contribution[]): string {
  const lines = new Set(shares.map(contributionLine));
  if (lines.size === 1) return [...lines][0]!;
  const any = contributionLine({ basis: 'revenue', value: null });
  const values = shares.map((c) => c.value ?? 0);
  if (!shares.length || values.some((v) => v <= 0)) return any;
  const basis = shares[0]!.basis;
  if (shares.some((c) => c.basis !== basis)) return `${any} Each product’s page says how much.`;
  const [least, most] = [Math.min(...values), Math.max(...values)];
  if (basis === 'fixed') return `From ${naira(least)} to ${naira(most)} from each one supports Educate an Orphan.`;
  return `From ${least}% to ${most}% of ${basis === 'revenue' ? 'the price' : 'WMT’s profit on each one'} supports Educate an Orphan.`;
}
export const SEPARATE = 'WMT is the seller. Educate an Orphan is a separate organisation.';

/** "Sun 3 Jan, 8pm", in the buyer's own time. */
export function dropText(at: string): string {
  const date = new Date(at);
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(date);
  const time = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).format(date).replace(':00', '').replace(/\s/g, '').toLowerCase();
  return `${day}, ${time}`;
}

const MESSAGES: Record<string, string> = {
  unavailable: 'Paying isn’t set up in this version of the store yet.',
  network: 'We couldn’t reach the store. Check your connection and try again. Nothing was charged.',
  sold_out: 'Something in your bag has just sold out. Nothing was charged.',
  not_dropped: 'Something in your bag isn’t out yet. Nothing was charged.',
  feature_paused: 'The store is closed at the moment. Nothing was charged.',
  stock_changed: 'Someone bought one while this was open. Close it and open it again to see what’s left.',
  not_allowed: 'Only the owner and admins can do this.',
};
export function storeMessage(error: unknown): string {
  const text = typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
  const key = Object.keys(MESSAGES).find((k) => text.includes(k));
  return key ? MESSAGES[key]! : 'That didn’t go through. Nothing was charged. Please try again.';
}

// The bag, kept on this device --------------------------------------------------------------------------------------

const BAG_KEY = 'wmt.store.bag';
export const MOST_OF_ONE = 10;
const listeners = new Set<() => void>();
const EMPTY: BagLine[] = [];
let bag: BagLine[] | null = null;

const isLine = (x: unknown): x is BagLine => {
  const line = x as BagLine | null;
  return Boolean(line && typeof line.product_id === 'string' && Array.isArray(line.variant_ids) && line.variant_ids.every((v) => typeof v === 'string')
    && Number.isInteger(line.quantity) && line.quantity >= 1 && line.quantity <= MOST_OF_ONE);
};
function read(): BagLine[] {
  if (bag) return bag;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(BAG_KEY) ?? '[]');
    bag = Array.isArray(saved) ? saved.filter(isLine) : EMPTY;
  } catch { bag = EMPTY; }
  return bag;
}
function write(next: BagLine[]) {
  bag = next;
  try { localStorage.setItem(BAG_KEY, JSON.stringify(next)); } catch { /* Storage is blocked: the bag lasts until the page closes. */ }
  listeners.forEach((l) => l());
}
const same = (a: BagLine, b: BagLine) => a.product_id === b.product_id && a.variant_ids.join() === b.variant_ids.join();

export const bagStore = {
  read,
  add: (line: BagLine) => {
    const now = read();
    const had = now.find((l) => same(l, line));
    write(had ? now.map((l) => (l === had ? { ...l, quantity: Math.min(MOST_OF_ONE, l.quantity + line.quantity) } : l)) : [...now, line]);
  },
  setQuantity: (line: BagLine, quantity: number) =>
    write(quantity < 1 ? read().filter((l) => !same(l, line)) : read().map((l) => (same(l, line) ? { ...l, quantity: Math.min(MOST_OF_ONE, quantity) } : l))),
  clear: () => write(EMPTY),
  /** Forget what's in memory, so the next read comes from the device (another tab changed it, and tests). */
  reload: () => { bag = null; listeners.forEach((l) => l()); },
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => { if (e.key === BAG_KEY || e.key === null) bagStore.reload(); };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); window.removeEventListener('storage', onStorage); };
}
export const useBag = () => useSyncExternalStore(subscribe, read);
