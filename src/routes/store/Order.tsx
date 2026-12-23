import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button, ButtonLink, ScreenSkeleton } from '../../components/ui';
import { naira } from '../../lib/membership';
import { catalogueKey, contributionLine, isCollected, orderKey, SEPARATE, useStore, type OrderStatus } from '../../lib/store';
import { StorePage } from './StorePage';
import s from './Store.module.css';

const STEPS: Array<[OrderStatus, string]> = [['paid', 'Paid'], ['packed', 'Packed'], ['sent', 'On its way'], ['delivered', 'Delivered']];
const TOP: Record<OrderStatus, { title: string; line: string }> = {
  pending: { title: 'Checking your payment', line: 'This usually takes a few seconds. You can leave this page. Paystack emails your receipt.' },
  paid: { title: 'Thank you, it’s paid', line: 'We’ll pack it next. Keep this page’s link to follow your order.' },
  packed: { title: 'It’s packed', line: 'It goes out next.' },
  sent: { title: 'It’s on its way', line: 'We’ll call if we need anything.' },
  delivered: { title: 'Delivered', line: 'Enjoy it.' },
  cancelled: { title: 'This order was cancelled', line: 'If you paid, your money is being sent back.' },
  refunded: { title: 'Refunded', line: 'The money goes back the way you paid. Your bank can take a few days to show it.' },
};
/** The same steps for an order the buyer comes for. */
const COLLECT_STEPS: typeof STEPS = [['paid', 'Paid'], ['packed', 'Packed'], ['sent', 'Ready'], ['delivered', 'Collected']];
const COLLECT_TOP: typeof TOP = {
  ...TOP, packed: { title: 'It’s packed', line: 'We’ll say here when it’s ready to collect.' },
  sent: { title: 'It’s ready to collect', line: 'It’s packed and waiting for you.' }, delivered: { title: 'Collected', line: 'Enjoy it.' },
};
/** Until we know which it is (the store hasn't loaded, or that way was taken off since): words true of both. */
const EITHER_STEPS: typeof STEPS = [['paid', 'Paid'], ['packed', 'Packed'], ['sent', 'Ready'], ['delivered', 'Done']];
const EITHER_TOP: typeof TOP = {
  ...TOP, packed: { title: 'It’s packed', line: 'We’ll say here when it’s ready.' },
  sent: { title: 'It’s ready', line: 'It’s packed. If you chose delivery, it’s on its way. If not, it’s waiting for you.' },
  delivered: { title: 'All done', line: 'Enjoy it.' },
};

/**
 * /store/order/:code (G-05b): the receipt. "Paid" is only ever what the server says. Anyone with the link can open
 * it, so it has no name, address, phone or email.
 */
export function Component() {
  const { code = '' } = useParams();
  const { api, base } = useStore();
  const order = useQuery({
    queryKey: orderKey(code), queryFn: () => api.order(code),
    refetchInterval: (q) => (q.state.data?.status === 'pending' ? 3_000 : 60_000),
  });
  const o = order.data;
  const catalogue = useQuery({ queryKey: catalogueKey, queryFn: () => api.catalogue(), enabled: Boolean(o) });
  const options = catalogue.data?.delivery ?? [];
  const [steps, top] = !o || !options.some((d) => d.name === o.delivery_name) ? [EITHER_STEPS, EITHER_TOP]
    : isCollected(o, options) ? [COLLECT_STEPS, COLLECT_TOP] : [STEPS, TOP];
  const at = o ? STEPS.findIndex(([status]) => status === o.status) : -1;
  return (
    <StorePage title="Your order">
      {order.isPending && <ScreenSkeleton label="Loading your order" hero={false} rows={4} />}
      {order.isError && !o && (
        <div className={s.state} role="alert"><h1>We couldn’t load your order</h1><p>Check your connection and try again. Your order is safe.</p>
          <Button variant="secondary" disabled={order.isFetching} onClick={() => void order.refetch()}>Try again</Button></div>
      )}
      {o === null && <div className={s.state}><h1>We can’t find that order</h1><p>Check the link and try again.</p><ButtonLink to={base} variant="secondary">See the store</ButtonLink></div>}
      {o && (
        <div className={s.receipt}>
          <div role="status"><h1 className={s.name}>{top[o.status].title}</h1><p className={s.about}>{top[o.status].line}</p></div>
          {at >= 0 && (
            <ol className={s.steps} aria-label="Where it is">
              {steps.map(([status, label], i) => <li key={status} className={i <= at ? s.done : undefined} aria-current={i === at ? 'step' : undefined}>{label}</li>)}
            </ol>
          )}
          <ul className={s.lines}>
            {o.items.map((i, n) => (
              <li key={n}>
                <div className={s.lineText}><span className={s.cardName}>{i.name}{i.quantity > 1 ? ` × ${i.quantity}` : ''}</span><span className={s.cardLine}>{i.detail}</span></div>
                <span className={s.linePrice}>{naira(i.price_kobo * i.quantity)}</span>
              </li>
            ))}
          </ul>
          <dl className={s.sums}>
            <div><dt>{o.delivery_name}</dt><dd>{o.delivery_kobo ? naira(o.delivery_kobo) : 'Free'}</dd></div>
            <div className={s.total}><dt>Total</dt><dd>{naira(o.total_kobo)}</dd></div>
          </dl>
          {o.status !== 'cancelled' && o.status !== 'refunded' && (
            <p className={s.give}><strong>{o.contribution_kobo ? `${naira(o.contribution_kobo)} of this supports Educate an Orphan.` : contributionLine({ basis: 'revenue', value: null })}</strong> {SEPARATE}</p>
          )}
          <p className={s.muted}>Order {o.code} · {new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(o.placed_at))}</p>
        </div>
      )}
    </StorePage>
  );
}
