import { useId, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink, FieldError } from '../../components/ui';
import { naira } from '../../lib/membership';
import { bagStore, catalogueKey, contributionLine, MOST_OF_ONE, priceBag, storeMessage, useBag, useStore, type BagLine, type Buyer, type Catalogue } from '../../lib/store';
import { WithCatalogue } from './StorePage';
import s from './Store.module.css';

/** /store/bag (G-05b): what's in it, how to get it, then Paystack. The server works out the total again. */
export function Component() {
  return <WithCatalogue title="Your bag">{(catalogue) => <Bag catalogue={catalogue} />}</WithCatalogue>;
}

type Field = 'name' | 'email' | 'phone' | 'address';

function Bag({ catalogue }: { catalogue: Catalogue }) {
  const { api, base } = useStore();
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const bag = useBag();
  const { lines, items_kobo, ready } = priceBag(bag, catalogue);
  const [deliveryId, setDeliveryId] = useState(catalogue.delivery[0]?.id ?? '');
  const delivery = catalogue.delivery.find((d) => d.id === deliveryId);
  const [buyer, setBuyer] = useState<Buyer>({ name: '', email: '', phone: '', address: '' });
  const [problems, setProblems] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (bag.length === 0) {
    return <div className={s.state}><h1>Your bag is empty</h1><ButtonLink to={base} variant="secondary">See the store</ButtonLink></div>;
  }

  async function pay(e: FormEvent) {
    e.preventDefault();
    const clean = { name: buyer.name.trim(), email: buyer.email.trim(), phone: buyer.phone.trim(), address: delivery?.needs_address ? buyer.address.trim() : '' };
    const wrong: typeof problems = {};
    if (!clean.name) wrong.name = 'Add your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)) wrong.email = 'Check your email address.';
    if (clean.phone.replace(/\D/g, '').length < 7) wrong.phone = 'Add a phone number we can reach you on.';
    if (delivery?.needs_address && clean.address.length < 8) wrong.address = 'Add the address to send it to.';
    setProblems(wrong); setError(null);
    const first = (['name', 'email', 'phone', 'address'] as const).find((f) => wrong[f]);
    if (first) { form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus(); return; }
    if (!delivery) return;
    setBusy(true);
    try {
      const { code, result } = await api.buy(bag, delivery.id, clean);
      // Closing Paystack keeps the bag. The order it started is never charged, and the server lets it lapse.
      if (result === 'closed') { setError('You closed the payment window. Nothing was charged, and your bag is still here.'); setBusy(false); return; }
      bagStore.clear();
      navigate(`${base}/order/${code}`, { replace: true });
    } catch (err) {
      setError(storeMessage(err));
      setBusy(false);
      // Prices or stock may have moved: show the bag as it stands now.
      void queryClient.invalidateQueries({ queryKey: catalogueKey });
    }
  }
  const field = (name: Field, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className={s.field}>
      <label htmlFor={`${id}-${name}`}>{label}</label>
      <input id={`${id}-${name}`} name={name} value={buyer[name]} disabled={busy} maxLength={120} aria-invalid={Boolean(problems[name])}
        aria-describedby={problems[name] ? `${id}-${name}-e` : undefined} onChange={(e) => setBuyer({ ...buyer, [name]: e.target.value })} {...extra} />
      <FieldError id={`${id}-${name}-e`}>{problems[name]}</FieldError>
    </div>
  );
  return (
    <div className={s.bag}>
      <h1 className={s.name}>Your bag</h1>
      <ul className={s.lines}>
        {lines.map(({ line, product, detail, each_kobo, problem }) => (
          <li key={line.product_id + line.variant_ids.join()}>
            <div className={s.lineText}>
              <span className={s.cardName}>{product?.name ?? 'No longer sold'}</span>
              {detail && <span className={s.cardLine}>{detail}</span>}
              {problem && <span className={s.lineProblem} role="alert">{problem}</span>}
              <Quantity line={line} name={product?.name ?? 'this item'} disabled={busy} />
            </div>
            <span className={s.linePrice}>{product ? naira(each_kobo * line.quantity) : ''}</span>
          </li>
        ))}
      </ul>
      <form ref={form} className={s.form} noValidate onSubmit={(e) => void pay(e)}>
        <h2 className={s.h2}>How to get it</h2>
        <fieldset className={s.delivery} disabled={busy}>
          <legend className={s.hidden}>Delivery</legend>
          {catalogue.delivery.map((d) => (
            <label key={d.id} className={d.id === deliveryId ? s.on : undefined}>
              <input type="radio" name="delivery" checked={d.id === deliveryId} onChange={() => setDeliveryId(d.id)} />
              <span>{d.name}</span><span>{d.price_kobo ? naira(d.price_kobo) : 'Free'}</span>
            </label>
          ))}
        </fieldset>
        {catalogue.delivery.length === 0 && <p className={s.muted}>There’s no way to get orders to you yet, so you can’t pay. Your bag will keep.</p>}
        {field('name', 'Your name', { autoComplete: 'name' })}
        {field('email', 'Email, for your receipt', { type: 'email', autoComplete: 'email', inputMode: 'email' })}
        {field('phone', 'Phone', { type: 'tel', autoComplete: 'tel', inputMode: 'tel' })}
        {delivery?.needs_address && (
          <div className={s.field}>
            <label htmlFor={`${id}-address`}>Address</label>
            <textarea id={`${id}-address`} name="address" maxLength={400} autoComplete="street-address" value={buyer.address} disabled={busy} aria-invalid={Boolean(problems.address)}
              aria-describedby={problems.address ? `${id}-address-e` : undefined} onChange={(e) => setBuyer({ ...buyer, address: e.target.value })} />
            <FieldError id={`${id}-address-e`}>{problems.address}</FieldError>
          </div>
        )}
        <p className={s.muted}>We use these only for this order.</p>
        <dl className={s.sums}>
          <div><dt>Items</dt><dd>{naira(items_kobo)}</dd></div>
          <div><dt>Delivery</dt><dd>{delivery ? (delivery.price_kobo ? naira(delivery.price_kobo) : 'Free') : '–'}</dd></div>
          <div className={s.total}><dt>Total</dt><dd>{naira(items_kobo + (delivery?.price_kobo ?? 0))}</dd></div>
        </dl>
        <p className={s.muted}>{contributionLine({ basis: 'revenue', value: null })}</p>
        {error && <p className={s.error} role="alert">{error}</p>}
        <div className={s.action}><Button type="submit" block disabled={busy || !ready || !delivery}>{busy ? 'Opening Paystack…' : 'Pay with Paystack'}</Button></div>
        {!ready && <p className={s.muted}>Sort out the item above first.</p>}
        <p className={s.after}><Link to={base}>Keep looking</Link></p>
      </form>
    </div>
  );
}

function Quantity({ line, name, disabled }: { line: BagLine; name: string; disabled: boolean }) {
  return (
    <span className={s.quantity}>
      <button type="button" disabled={disabled} aria-label={line.quantity === 1 ? `Remove ${name}` : `One fewer ${name}`} onClick={() => bagStore.setQuantity(line, line.quantity - 1)}>{line.quantity === 1 ? 'Remove' : '−'}</button>
      <span aria-label={`${line.quantity} of ${name}`} role="status">{line.quantity}</span>
      <button type="button" disabled={disabled || line.quantity >= MOST_OF_ONE} aria-label={`One more ${name}`} onClick={() => bagStore.setQuantity(line, line.quantity + 1)}>+</button>
    </span>
  );
}
