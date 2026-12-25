import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { JoinLink } from '../website/JoinLink';
import { useQuery } from '@tanstack/react-query';
import { Logo } from '../../components/Logo';
import { Button } from '../../components/ui';
import site from '../website/Website.module.css';
import { WebsitePage } from '../website/WebsitePage';
import { joinWhen, useJoinOpen } from '../../lib/joinOpen';
import { catalogueKey, SEPARATE, useBag, useStore, type Catalogue, type ProductType } from '../../lib/store';
import s from './Store.module.css';

/** The store's own top and bottom (G-05b). It's a public page, so there are no tabs and no sign-in. */
export function StorePage({ title, children, bag = true, loading = false }: { title: string; children: ReactNode; bag?: boolean; loading?: boolean }) {
  const { base } = useStore();
  const count = useBag().reduce((n, l) => n + l.quantity, 0);
  useEffect(() => { document.title = `${title} · WMT Store`; }, [title]);
  return (
    <div className={s.page}>
      <header className={s.top}>
        <Link to={base} className={s.home} aria-label="WMT Store">
          <span className={s.logoLight}><Logo variant="coloured-on-light" height={30} alt="" /></span>
          <span className={s.logoDark}><Logo variant="coloured" height={30} alt="" /></span>
          <span>Store</span>
        </Link>
        {bag && <Link to={`${base}/bag`} className={s.bagLink}>Bag{count > 0 && <span className={s.bagCount}>{count}</span>}</Link>}
      </header>
      <main id="main" className={s.main} data-loading={loading || undefined}>{children}</main>
      <footer className={s.foot}>
        {bag && <p>{SEPARATE}</p>}
        {bag && <p>Coins can’t be spent here, and buying doesn’t earn any.</p>}
        <p><Link to="/terms">Terms</Link> · <Link to="/privacy">Privacy</Link> · <Link to="/contact">Contact</Link></p>
      </footer>
    </div>
  );
}

/** Loads what's for sale, and stands in for the page until it has: loading, closed, or no connection. */
export function WithCatalogue({ title, children }: { title: string; children: (catalogue: Catalogue) => ReactNode }) {
  const { api } = useStore();
  const catalogue = useQuery({ queryKey: catalogueKey, queryFn: () => api.catalogue(), staleTime: 30_000 });
  const data = catalogue.data;
  if (data?.open) return <StorePage title={title}>{children(data)}</StorePage>;
  // N-142: until it opens this is a page of the website. Loading looks the same, so a visitor doesn't see two designs.
  if (data || catalogue.isPending) return <Shut loading={!data} />;
  return (
    <StorePage title="Store" bag={false}>
      <div className={s.state} role="alert">
        <h1>We couldn’t load the store</h1>
        <p>Check your connection and try again.</p>
        <Button variant="secondary" disabled={catalogue.isFetching} onClick={() => void catalogue.refetch()}>Try again</Button>
      </div>
    </StorePage>
  );
}

function Shut({ loading }: { loading: boolean }) {
  const { closed } = useJoinOpen();
  useEffect(() => { document.title = 'Store · WMT'; }, []);
  return (
    <WebsitePage>
      {loading ? <p role="status">Loading the store…</p> : (
        <>
          <h1>The store isn’t open yet</h1>
          {/* While sign-ups are closed, a Join button here ("Opens 26 December") reads as the store's own date. */}
          {closed && <p>Sign-ups for WMT 2027 open {joinWhen()}.</p>}
          <div className={site.stack}>
            {!closed && <JoinLink className={site.button} />}
            <Link className={closed ? site.button : site.ghost} to="/">Back to home</Link>
          </div>
        </>
      )}
    </WebsitePage>
  );
}

const SHAPES: Record<ProductType, string> = {
  tote: 'M30 44h60l5 62H25zM42 44V32a18 18 0 0 1 36 0v12',
  tee: 'M44 24 20 36l8 22 10-4v52h44V54l10 4 8-22-24-12c-3 7-8 10-16 10s-13-3-16-10z',
  bucket_hat: 'M40 36c2-8 38-8 40 0l6 28c12 5 18 11 16 17-12 8-72 8-84 0-2-6 4-12 16-17zM34 64c12 6 40 6 52 0',
  bottle: 'M50 18h20v12H50zM46 38c0-5 4-8 8-8h12c4 0 8 3 8 8v62a6 6 0 0 1-6 6H52a6 6 0 0 1-6-6z',
  tumbler: 'M36 30h48v8H36zM40 38h40l-5 66a4 4 0 0 1-4 4H49a4 4 0 0 1-4-4z',
  bundle: 'M24 48h72v58H24zM20 34h80v14H20zM60 34v72M60 34c-8-16-26-12-20-2 3 4 12 2 20 2zm0 0c8-16 26-12 20-2-3 4-12 2-20 2z',
};

/** A plain outline in the product's colour, until there are photos. */
export function Placeholder({ type, hex, soldOut }: { type: ProductType; hex?: string; soldOut?: boolean }) {
  return (
    <span className={soldOut ? `${s.picture} ${s.gone}` : s.picture} aria-hidden="true">
      <svg viewBox="0 0 120 124"><path d={SHAPES[type]} fill={hex ?? 'none'} fillRule="evenodd" /></svg>
      <span>Photo to come</span>
    </span>
  );
}
