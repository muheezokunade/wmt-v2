import { Link } from 'react-router-dom';
import { contributionLine, dropText, isDropped, isSoldOut, PRODUCT_TYPES, useStore, type Catalogue, type Product } from '../../lib/store';
import { naira } from '../../lib/membership';
import { Placeholder, WithCatalogue } from './StorePage';
import s from './Store.module.css';

/** /store (G-05b): what's coming, then each collection. */
export function Component() {
  return <WithCatalogue title="Shop">{(catalogue) => <List catalogue={catalogue} />}</WithCatalogue>;
}

function List({ catalogue }: { catalogue: Catalogue }) {
  const coming = catalogue.products.filter((p) => !isDropped(p)).sort((a, b) => Date.parse(a.drop_at!) - Date.parse(b.drop_at!));
  const out = catalogue.products.filter((p) => isDropped(p));
  // In the order the server lists them; anything without a collection comes last.
  const names = [...new Set(out.map((p) => p.collection))].sort((a, b) => Number(a === null) - Number(b === null));
  // The share itself when it's the same for everything; otherwise each product's own page says it.
  const shares = new Set(catalogue.products.map((p) => contributionLine(p.contribution)));
  return (
    <>
      <div className={s.intro}>
        <h1>WMT Store</h1>
        <p>{shares.size === 1 ? [...shares][0] : contributionLine({ basis: 'revenue', value: null })}</p>
      </div>
      {catalogue.products.length === 0 && <p className={s.muted}>Nothing here yet. Come back soon.</p>}
      {coming.length > 0 && <Section title="Coming soon" products={coming} all={catalogue.products} />}
      {names.map((name) => <Section key={name ?? ''} title={name ?? (names.length > 1 ? 'Everyday' : 'Everything')} products={out.filter((p) => p.collection === name)} all={catalogue.products} />)}
    </>
  );
}

function Section({ title, products, all }: { title: string; products: Product[]; all: Product[] }) {
  const { base } = useStore();
  return (
    <section aria-label={title}>
      <h2 className={s.h2}>{title}</h2>
      <ul className={s.grid}>
        {products.map((p) => {
          const soldOut = isDropped(p) && isSoldOut(p, all);
          // The day only; the product's page has the time.
          const tag = !isDropped(p) ? `Out ${dropText(p.drop_at!).split(',')[0]}` : p.limited && !soldOut ? 'Limited' : null;
          const colours = [...new Map(p.variants.map((v) => [v.colour, v.hex])).entries()];
          return (
            <li key={p.id}>
              <Link to={`${base}/${p.slug}`} className={s.card}>
                <span className={s.photo}>
                  <Placeholder type={p.type} hex={colours[0]?.[1]} soldOut={soldOut} />
                  {soldOut && <span className={s.soldOut}>Sold out</span>}
                </span>
                <span className={s.cardName}>{p.name}</span>
                <span className={s.cardLine}>{PRODUCT_TYPES[p.type]}{colours.length > 1 ? ` · ${colours.length} colours` : ''}</span>
                <span className={s.cardPrice}>{naira(p.price_kobo)}{tag && <span className={s.tag}>{tag}</span>}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
