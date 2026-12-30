import { useId, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, ButtonLink } from '../../components/ui';
import { naira } from '../../lib/membership';
import {
  bagStore, contributionLine, dropText, isDropped, isSoldOut, parts, PRODUCT_TYPES, SEPARATE, useStore, type Catalogue, type Product, type Variant,
} from '../../lib/store';
import { Placeholder, WithCatalogue } from './StorePage';
import { Fold } from '../../components/ui/Fold';
import s from './Store.module.css';

/** /store/:slug (G-05b): pick a colour and a size (for each item, in a bundle), then add it to the bag. */
export function Component() {
  const { slug } = useParams();
  const { base } = useStore();
  return (
    <WithCatalogue title="Shop">
      {(catalogue) => {
        const product = catalogue.products.find((p) => p.slug === slug);
        return product ? <Details key={product.id} product={product} catalogue={catalogue} /> : (
          <div className={s.state}><h1>That isn’t in the store</h1><p>It may have sold out for good.</p><ButtonLink to={base} variant="secondary">See everything</ButtonLink></div>
        );
      }}
    </WithCatalogue>
  );
}

function Details({ product, catalogue }: { product: Product; catalogue: Catalogue }) {
  const { base } = useStore();
  const items = parts(product, catalogue.products);
  const [picked, setPicked] = useState<Array<Variant | null>>(() => items.map(() => null));
  const [looking, setLooking] = useState<string | undefined>(items[0]?.variants[0]?.hex);
  const [said, setSaid] = useState<'added' | 'choose' | null>(null);
  const gone = isSoldOut(product, catalogue.products);
  const out = isDropped(product);
  const bundle = product.type === 'bundle';

  function add() {
    if (picked.some((v) => !v)) { setSaid('choose'); return; }
    bagStore.add({ product_id: product.id, variant_ids: picked.map((v) => v!.id), quantity: 1 });
    setSaid('added');
  }
  return (
    <article className={s.product}>
      <div className={s.bigPicture}><Placeholder type={product.type} hex={bundle ? undefined : looking} /></div>
      <div>
        <p className={s.kicker}>{[product.collection, PRODUCT_TYPES[product.type]].filter(Boolean).join(' · ')}</p>
        <h1 className={s.name}>{product.name}</h1>
        <p className={s.price}>{naira(product.price_kobo)}{product.limited && <span className={s.tag}>Limited</span>}</p>
        {product.description && <p className={s.about}><Fold>{product.description}</Fold></p>}
        <p className={s.give}><strong>{contributionLine(product.contribution)}</strong> {SEPARATE}</p>
        {!out ? <p className={s.hold} role="status">Out {dropText(product.drop_at!)}. You can pick yours then.</p>
          : gone ? <p className={s.hold} role="status">Sold out.</p> : (
            <>
              {items.map((item, i) => (
                <Picker key={i} title={bundle ? `${item.name}${items.filter((x) => x === item).length > 1 ? ` ${items.slice(0, i + 1).filter((x) => x === item).length}` : ''}` : null}
                  item={item} onPick={(v, hex) => { setPicked((now) => now.map((x, n) => (n === i ? v : x))); if (hex) setLooking(hex); setSaid(null); }} />
              ))}
              {said === 'choose' && <p className={s.error} role="alert">{bundle ? 'Choose a colour and size for everything in it first.' : 'Choose yours first.'}</p>}
              {said === 'added' && <p className={s.hold} role="status">In your bag. <Link to={`${base}/bag`}>Go to your bag</Link></p>}
              <div className={s.action}><Button block onClick={add}>Add to bag</Button></div>
            </>
          )}
      </div>
    </article>
  );
}

/** Colour first, then the sizes that colour comes in. One of something is picked already. */
function Picker({ title, item, onPick }: { title: string | null; item: Product; onPick: (variant: Variant | null, hex?: string) => void }) {
  const id = useId();
  const colours = [...new Map(item.variants.map((v) => [v.colour, v])).values()];
  const [colour, setColour] = useState<string | null>(null);
  const [size, setSize] = useState<string | null>(null);
  const sized = item.variants.some((v) => v.size);
  const sizes = item.variants.filter((v) => v.size && (!colour || v.colour === colour));
  const left = (of: Variant[]) => of.reduce((n, v) => n + v.stock, 0);

  function choose(nextColour: string | null, nextSize: string | null, hex?: string) {
    // A size the new colour doesn't come in, or has run out of, has to be picked again.
    const found = item.variants.find((v) => v.colour === nextColour && (!sized || v.size === nextSize) && v.stock > 0) ?? null;
    const keep = sized && nextSize && item.variants.some((v) => v.colour === nextColour && v.size === nextSize && v.stock > 0) ? nextSize : null;
    setColour(nextColour); setSize(nextColour ? keep : nextSize);
    onPick(nextColour && (!sized || keep) ? found : null, hex);
  }
  const chosen = item.variants.find((v) => v.colour === colour && (!sized || v.size === size));
  return (
    <div className={s.picker}>
      {title && <h2>{title}</h2>}
      <fieldset>
        <legend>Colour</legend>
        {colours.map((v) => {
          const none = left(item.variants.filter((x) => x.colour === v.colour)) < 1;
          return (
            <label key={v.colour} className={colour === v.colour ? s.on : undefined}>
              <input type="radio" name={`${id}-colour`} checked={colour === v.colour} disabled={none} onChange={() => choose(v.colour, size, v.hex)} />
              <span className={s.dot} style={{ background: v.hex }} aria-hidden="true" />{v.colour}{none && <span> (sold out)</span>}
            </label>
          );
        })}
      </fieldset>
      {sized && (
        <fieldset disabled={!colour}>
          <legend>Size{!colour && <span> (choose a colour first)</span>}</legend>
          {[...new Map(sizes.map((v) => [v.size, v])).values()].map((v) => {
            const none = Boolean(colour) && v.stock < 1;
            return (
              <label key={v.size} className={colour && size === v.size ? s.on : undefined}>
                <input type="radio" name={`${id}-size`} checked={Boolean(colour) && size === v.size} disabled={none} onChange={() => choose(colour, v.size)} />{v.size}{none && <span> (sold out)</span>}
              </label>
            );
          })}
        </fieldset>
      )}
      {chosen && chosen.stock <= 5 && <p className={s.muted}>{chosen.stock} left in this one.</p>}
    </div>
  );
}
