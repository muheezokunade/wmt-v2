import { notLoaded } from '../../lib/loaded';
import { useId, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { StillTaps } from '../../components/StillTaps';
import { useSpace } from '../../app/space';
import { LoadError, Button, ScreenSkeleton, SubHeader, TextButton, Toggle } from '../../components/ui';
import { ChevronIcon } from '../../components/ui/icons';
import { naira } from '../../lib/membership';
import { formatDateTimeIn } from '../../lib/time';
import {
  adminStoreKey, catalogueKey, isCollected, isDropped, isSoldOut, PRODUCT_TYPES, storeMessage, useStore, type AdminOrder, type AdminProduct, type Contribution, type OrderStatus, type ProductType, type Variant,
} from '../../lib/store';
import { useFormInView } from './useFormInView';
import { LongText } from '../../components/LongText';
import { TOO_LONG, overLong } from '../../lib/longWords';
import s from './Admin.module.css';
import m from './Selling.module.css';

const when = (at: string) => formatDateTimeIn(new Date(at), 'Africa/Lagos', false);
/** The one step forward from each state. Cancelling or refunding is separate: it moves money. */
const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; label: string }>> = {
  paid: { to: 'packed', label: 'Mark as packed' }, packed: { to: 'sent', label: 'Mark as sent' }, sent: { to: 'delivered', label: 'Mark as delivered' },
};
const WORD: Record<OrderStatus, string> = { pending: 'NOT PAID', paid: 'TO PACK', packed: 'TO SEND', sent: 'ON ITS WAY', delivered: 'DELIVERED', cancelled: 'CANCELLED', refunded: 'REFUNDED' };
/** Nothing is sent when the buyer comes for it. */
const NEXT_COLLECT: typeof NEXT = { ...NEXT, packed: { to: 'sent', label: 'Mark as ready to collect' }, sent: { to: 'delivered', label: 'Mark as collected' } };
const WORD_COLLECT: typeof WORD = { ...WORD, packed: 'PACKED', sent: 'READY TO COLLECT', delivered: 'COLLECTED' };
/** Five or fewer is worth restocking. */
const LOW = 5;

/** /admin/store (G-05b): orders, products and stock, and what the store has raised for Educate an Orphan. */
export function Component() {
  const space = useSpace();
  const { api } = useStore();
  const queryClient = useQueryClient();
  const allowed = space.role === 'owner' || space.role === 'admin';
  const store = useQuery({ queryKey: adminStoreKey(space.id), enabled: allowed, refetchInterval: 60_000, queryFn: () => api.admin(space.id) });
  const [editing, setEditing] = useState<AdminProduct | 'new' | null>(null);
  const refresh = async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: adminStoreKey(space.id) }), queryClient.invalidateQueries({ queryKey: catalogueKey })]);
  };
  if (!allowed) {
    return (
      <>
        <SubHeader title="Merch store" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>Only the group owner and admins can manage the store.</p>
      </>
    );
  }
  const data = store.data;
  const live = data?.orders.filter((o) => NEXT[o.status]) ?? [];
  const over = data?.orders.filter((o) => !NEXT[o.status] && o.status !== 'pending') ?? [];
  return (
    <>
      <SubHeader title="Merch store" subline="Orders, products and what it raises" backTo="/you" />
      <div className={`${s.body} ${s.wide}`}>
        {store.isPending && <ScreenSkeleton label="Loading the store" hero={false} rows={4} />}
        {notLoaded(store) && <LoadError what="the store" reads={[store]} />}
        {/* Reviewer (18 Dec): switched off (merch_store), the database refuses every change, so the page offers none. */}
        {data && !data.open && <p className={s.summary} role="status">The store is switched off. Muheez turns it on when it’s ready.</p>}
        {data && data.open && (
          <>
            <div className={s.sectionHead}><h2>Orders to do</h2><span className={s.badge}>{live.length}</span></div>
            {live.length === 0 && <p className={s.empty}>Nothing to pack or send.</p>}
            <StillTaps of={live.map((o) => o.id + o.status).join()}>
              {live.map((o) => <OrderCard key={o.id} order={o} collect={isCollected(o, data.delivery)} onMove={async (to) => { await api.moveOrder(o.id, to, ''); await refresh(); }} />)}
            </StillTaps>

            <div className={s.sectionHead}><h2>For Educate an Orphan</h2></div>
            <dl className={m.stats}>
              <div className={m.stat}>
                <dt>So far</dt><dd className={m.from}>from paid orders, less refunds</dd><dd className={m.amount}>{naira(data.contributed.total_kobo)}</dd>
              </div>
              {data.contributed.quarters.slice(0, 3).map((q) => (
                <div key={q.quarter} className={m.stat}>
                  <dt>{q.quarter}</dt><dd className={m.from}>from {naira(q.sales_kobo)} of sales</dd><dd className={m.amount}>{naira(q.contributed_kobo)}</dd>
                </div>
              ))}
            </dl>
            {data.contributed.undecided > 0 && <p className={s.summary}>{data.contributed.undecided} {data.contributed.undecided === 1 ? 'item was' : 'items were'} sold before a share was set, so {data.contributed.undecided === 1 ? 'it isn’t' : 'they aren’t'} counted here.</p>}

            <div className={m.headRow}>
              <h2>Products <span className={m.count}>{data.products.length}</span></h2>
              <Button variant="secondary" onClick={() => setEditing('new')}>Add a product</Button>
            </div>
            {data.products.length === 0 && editing === null && <p className={s.empty}>No products yet. Add one, and show it when it’s ready.</p>}
            <div className={s.lookGroup}>
              {data.products.map((p) => {
                const gone = isSoldOut(p, data.products);
                const left = p.variants.reduce((n, v) => n + v.stock, 0);
                return (
                  <button key={p.id} type="button" className={`${s.item} ${editing !== 'new' && editing?.id === p.id ? s.itemOn : ''}`} style={{ alignItems: 'center' }} onClick={() => setEditing(p)}>
                    <span className={s.itemBody}>
                      <span className={s.itemName} style={{ display: 'block' }}>{p.name}</span>
                      <span className={s.itemLine} style={{ display: 'block' }}>
                        {PRODUCT_TYPES[p.type]} · {naira(p.price_kobo)} · <span className={gone || (p.type !== 'bundle' && left <= LOW) ? m.warn : undefined}>{gone ? 'Sold out' : p.type === 'bundle' ? 'In stock' : `${left} left`}</span>
                      </span>
                    </span>
                    <span className={`${s.badge} ${p.shown && !gone ? s.badgeOk : ''}`}>{!p.shown ? 'HIDDEN' : isDropped(p) ? 'SHOWN' : 'COMING SOON'}</span>
                    <ChevronIcon />
                  </button>
                );
              })}
            </div>
            {editing !== null && (
              <ProductForm key={editing === 'new' ? 'new' : editing.id} product={editing === 'new' ? null : editing} all={data.products} onClose={() => setEditing(null)}
                onSave={async (product, isNew) => { await api.saveProduct(space.id, product, isNew); setEditing(null); await refresh(); }} />
            )}

            {over.length > 0 && (
              <>
                <div className={s.sectionHead}><h2>Done</h2></div>
                <div className={s.lookGroup}>
                  {over.map((o) => (
                    <div key={o.id} className={s.item}>
                      <div className={s.itemBody}>
                        <div className={s.itemName}>{o.buyer?.name ?? items(o)}</div>
                        <div className={s.itemLine}>{o.buyer?.name ? `${items(o)} · ` : ''}{naira(o.total_kobo)} · {when(o.placed_at)} · {o.code}</div>
                      </div>
                      <span className={`${s.badge} ${o.status === 'delivered' ? s.badgeOk : ''}`}>{(isCollected(o, data.delivery) ? WORD_COLLECT : WORD)[o.status]}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}

const items = (o: AdminOrder) => o.items.map((i) => i.name).join(', ');

function OrderCard({ order: o, collect, onMove }: { order: AdminOrder; collect: boolean; onMove: (to: OrderStatus) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = (collect ? NEXT_COLLECT : NEXT)[o.status]!;
  return (
    <section className={s.detail} style={{ marginTop: 12 }} aria-label={`Order ${o.code}`}>
      <div className={s.detailLabel}>{(collect ? WORD_COLLECT : WORD)[o.status]}</div>
      {o.buyer && (
        <>
          <p className={s.detailTitle}>{o.buyer.name}</p>
          {!collect && o.buyer.address && <p className={`${s.detailLine} ${m.address}`}>{o.buyer.address}</p>}
          <div className={m.contact}>
            {o.buyer.phone && <a href={`tel:${o.buyer.phone.replace(/[^\d+]/g, '')}`}>{o.buyer.phone}</a>}
            {o.buyer.email && <a href={`mailto:${o.buyer.email}`}>{o.buyer.email}</a>}
          </div>
        </>
      )}
      {o.items.map((i, n) => <p key={n} className={o.buyer ? s.detailLine : s.detailTitle} style={o.buyer ? { fontWeight: 600 } : undefined}>{i.quantity} × {i.name}{i.detail ? `, ${i.detail}` : ''}</p>)}
      <p className={s.detailLine}>{naira(o.total_kobo)} · {o.delivery_name} · {when(o.placed_at)}</p>
      <div style={{ marginTop: 14 }}>
        <Button disabled={busy} onClick={() => {
          setBusy(true); setError(null);
          void onMove(next.to).catch((err: unknown) => setError(storeMessage(err))).finally(() => setBusy(false));
        }}>{next.label}</Button>
      </div>
      {error && <p className={s.detailLine} role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      <p className={m.reference}>Order {o.code}</p>
    </section>
  );
}

const slugOf = (name: string) => name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
/** For a datetime-local field, in this device's time. */
const local = (at: string | null) => (at ? new Date(Date.parse(at) - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
type Row = { id: string; colour: string; hex: string; size: string; stock: string };
let made = 0;
const blank = (): Row => ({ id: `new-${++made}`, colour: '', hex: '#171a20', size: '', stock: '0' });

function ProductForm({ product, all, onClose, onSave }: {
  product: AdminProduct | null; all: AdminProduct[]; onClose: () => void; onSave: (product: AdminProduct, isNew: boolean) => Promise<void>;
}) {
  const id = useId();
  const heading = useFormInView();
  const [name, setName] = useState(product?.name ?? '');
  const [type, setType] = useState<ProductType>(product?.type ?? 'tote');
  const [collection, setCollection] = useState(product?.collection ?? '');
  const [description, setDescription] = useState(product?.description ?? '');
  const [price, setPrice] = useState(product ? String(product.price_kobo / 100) : '');
  const [drop, setDrop] = useState(local(product?.drop_at ?? null));
  const [limited, setLimited] = useState(product?.limited ?? false);
  const [shown, setShown] = useState(product?.shown ?? false);
  const [basis, setBasis] = useState<Contribution['basis']>(product?.contribution.basis ?? 'revenue');
  const [share, setShare] = useState(product?.contribution.value == null ? '' : String(product.contribution.basis === 'fixed' ? product.contribution.value / 100 : product.contribution.value));
  const [rows, setRows] = useState<Row[]>(() => product?.variants.map((v) => ({ ...v, size: v.size ?? '', stock: String(v.stock) })) ?? [blank()]);
  const [inside, setInside] = useState<Record<string, number>>(() => Object.fromEntries((product?.bundle_of ?? []).map((b) => [b.product_id, b.quantity])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bundle = type === 'bundle';
  const change = (row: Row, next: Partial<Row>) => setRows((now) => now.map((r) => (r === row ? { ...r, ...next } : r)));

  async function save(e: FormEvent) {
    e.preventDefault();
    const amount = Number(price);
    const given = share.trim() === '' ? null : Number(share);
    const variants: Variant[] = rows.map((r) => ({ id: r.id, colour: r.colour.trim(), hex: r.hex, size: r.size.trim() || null, stock: Number(r.stock) }));
    const names = variants.map((v) => `${v.colour}/${v.size ?? ''}`.toLowerCase());
    const bundle_of = Object.entries(inside).filter(([, q]) => q > 0).map(([product_id, quantity]) => ({ product_id, quantity }));
    const problem = name.trim().length < 2 ? 'Give it a name first.'
      : !(amount > 0) || Math.round(amount * 100) / 100 !== amount ? 'Add a price in naira.'
      : given !== null && !(given > 0 && (basis === 'fixed' ? given <= amount : given <= 100)) ? (basis === 'fixed' ? 'The share can’t be more than the price.' : 'The share has to be between 0 and 100%.')
      : bundle && bundle_of.reduce((n, b) => n + b.quantity, 0) < 2 ? 'Put at least two items in the bundle.'
      : !bundle && (!variants.length || variants.some((v) => !v.colour)) ? 'Name each colour.'
      : !bundle && new Set(names).size < names.length ? 'Two rows have the same colour and size.'
      : !bundle && variants.some((v) => v.size) && variants.some((v) => !v.size) ? 'Give every row a size, or none.'
      : !bundle && rows.some((r, i) => r.stock.trim() === '' || !Number.isInteger(variants[i]!.stock) || variants[i]!.stock < 0) ? 'Stock has to be a whole number, 0 or more.' : null;
    if (problem) { setError(problem); return; }
    if (overLong(description)) { setError(TOO_LONG); return; }
    setBusy(true); setError(null);
    try {
      await onSave({
        id: product?.id ?? '', slug: product?.slug ?? slugOf(name), name: name.trim(), type, collection: collection.trim() || null, description: description.trim(),
        price_kobo: Math.round(amount * 100), drop_at: drop ? new Date(drop).toISOString() : null, limited, shown,
        contribution: { basis, value: given === null ? null : basis === 'fixed' ? Math.round(given * 100) : given },
        variants: bundle ? [] : variants, bundle_of: bundle ? bundle_of : [],
      }, !product);
    } catch (err) { setError(storeMessage(err)); setBusy(false); }
  }
  return (
    <form className={s.detail} style={{ marginTop: 16 }} aria-label={product ? `Change ${product.name}` : 'Add a product'} noValidate onSubmit={(e) => void save(e)}>
      <h3 ref={heading} tabIndex={-1} className={s.detailTitle} style={{ marginTop: 0, scrollMarginTop: 16, outline: 'none' }}>{product ? 'Change this product' : 'Add a product'}</h3>
      <label className={s.label} htmlFor={`${id}-name`}>Name</label>
      <input id={`${id}-name`} className={s.input} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <div className={s.row2}>
        <div>
          <label className={s.label} style={{ marginTop: 0 }} htmlFor={`${id}-type`}>Type</label>
          <select id={`${id}-type`} className={s.select} value={type} onChange={(e) => setType(e.target.value as ProductType)}>
            {Object.entries(PRODUCT_TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <div>
          <label className={s.label} style={{ marginTop: 0 }} htmlFor={`${id}-price`}>Price (₦)</label>
          <input id={`${id}-price`} className={s.input} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
      </div>
      <label className={s.label} htmlFor={`${id}-collection`}>Collection (optional)</label>
      <input id={`${id}-collection`} className={s.input} maxLength={60} value={collection} onChange={(e) => setCollection(e.target.value)} />
      <label className={s.label} htmlFor={`${id}-about`}>About it (optional)</label>
      <LongText id={`${id}-about`} className={s.textarea} value={description} onChange={(e) => setDescription(e.target.value)} />
      {bundle ? (
        <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
          <legend className={s.label}>What’s in it</legend>
          {all.filter((p) => p.type !== 'bundle').map((p) => (
            <div key={p.id} className={s.line}>
              <label htmlFor={`${id}-in-${p.id}`} style={{ flex: 1 }}>{p.name}</label>
              <select id={`${id}-in-${p.id}`} className={s.select} style={{ width: 88 }} value={inside[p.id] ?? 0} onChange={(e) => setInside({ ...inside, [p.id]: Number(e.target.value) })}>
                {[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          ))}
        </fieldset>
      ) : (
        <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
          <legend className={s.label}>Colours, sizes and stock</legend>
          <div className={s.stack}>
            {rows.map((r, i) => (
              <div key={r.id} style={{ display: 'grid', gridTemplateColumns: '48px minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr)', gap: 8 }}>
                <input type="color" aria-label={`Row ${i + 1}: shade`} value={r.hex} onChange={(e) => change(r, { hex: e.target.value })} style={{ width: 48, height: 48, padding: 4, border: '1px solid var(--field-border)', borderRadius: 4, background: 'var(--surface)' }} />
                <input className={s.input} aria-label={`Row ${i + 1}: colour`} placeholder="Colour" maxLength={30} value={r.colour} onChange={(e) => change(r, { colour: e.target.value })} />
                <input className={s.input} aria-label={`Row ${i + 1}: size`} placeholder="Size" maxLength={12} value={r.size} onChange={(e) => change(r, { size: e.target.value })} />
                <input className={s.input} aria-label={`Row ${i + 1}: stock`} placeholder="Stock" inputMode="numeric" value={r.stock} onChange={(e) => change(r, { stock: e.target.value })} />
              </div>
            ))}
          </div>
          <TextButton onClick={() => setRows([...rows, { ...blank(), colour: rows.at(-1)?.colour ?? '', hex: rows.at(-1)?.hex ?? '#171a20' }])}>Add a row</TextButton>
          {rows.length > 1 && <> <TextButton onClick={() => setRows(rows.slice(0, -1))}>Remove the last row</TextButton></>}
        </fieldset>
      )}
      <div className={s.row2}>
        <div>
          <label className={s.label} style={{ marginTop: 0 }} htmlFor={`${id}-basis`}>Share for Educate an Orphan</label>
          <select id={`${id}-basis`} className={s.select} value={basis} onChange={(e) => setBasis(e.target.value as Contribution['basis'])}>
            <option value="revenue">% of the price</option><option value="profit">% of the profit</option><option value="fixed">₦ for each one</option>
          </select>
        </div>
        <div>
          <label className={s.label} style={{ marginTop: 0 }} htmlFor={`${id}-share`}>{basis === 'fixed' ? 'Amount (₦)' : 'Percent'}</label>
          <input id={`${id}-share`} className={s.input} inputMode="decimal" placeholder="Not decided" value={share} onChange={(e) => setShare(e.target.value)} />
        </div>
      </div>
      <p className={s.summary}>Left empty, buyers see “Part of every purchase”, with no number.</p>
      <label className={s.label} htmlFor={`${id}-drop`}>On sale from (optional)</label>
      <input id={`${id}-drop`} className={s.input} type="datetime-local" value={drop} onChange={(e) => setDrop(e.target.value)} />
      <Toggle title="Limited" subline="Says “Limited” next to the price" checked={limited} onChange={setLimited} />
      <Toggle title="Show in the store" subline="Before its sale date it shows as coming soon" checked={shown} onChange={setShown} />
      {error && <p className={s.errors} role="alert">{error}</p>}
      <div className={s.row2}>
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
