import { useEffect, useState } from 'react';
import { drawShareCard } from '../../lib/drawShareCard';
import { familyWeekCard } from '../../lib/shareCard';
import { EDGES, LONG_PERSON, SAMPLES, SAMPLE_PERSON, samplePhoto } from './shareCardSamples';
import s from './ShareCards.module.css';

/**
 * /dev/share-cards (and /dev/share): every share card as the 1080×1920 picture a member shares (CARD-02,
 * docs/design/share-cards-v2), with sample data, the cases that break a layout, and with a photo behind it.
 * Nothing talks to Supabase. (The ayah card is at /dev/ayah-card.)
 */
type Size = 'fit' | 'actual' | 'thumb';
type Behind = 'sky' | 'sunrise' | 'day' | 'dusk' | 'bright' | 'busy' | 'dark';
// STORY-APART: ?family=83,75 draws the family week with that % and target, alone (the pictures for #998).
const FAMILY = new URLSearchParams(window.location.search).get('family')?.split(',').map(Number);
const CARDS = FAMILY ? [{ id: 'family', name: 'Family week', where: '', long: false,
  card: familyWeekCard({ title: 'Falah family', pct: FAMILY[0]!, target: FAMILY[1]!, people: 4, names: ['Muheez', 'Aisha', 'Yusuf', 'Halimah'] }) }]
  : [...SAMPLES, ...EDGES];

export function Component() {
  const asked = new URLSearchParams(window.location.search);
  const [size, setSize] = useState<Size>((asked.get('size') as Size | null) ?? 'fit');
  const [behind, setBehind] = useState<Behind>((asked.get('photo') as Behind | null) ?? 'sky');
  const [drawn, setDrawn] = useState<{ behind: Behind; urls: string[] }>({ behind, urls: [] });

  useEffect(() => {
    let live = true;
    const made: string[] = [];
    void (async () => {
      const photo = behind === 'bright' || behind === 'busy' || behind === 'dark' ? samplePhoto(behind) : null;
      // One at a time: thirty full-size canvases at once is more than a phone has room for.
      for (const { card, long } of CARDS) {
        if (!live) return;
        made.push(URL.createObjectURL(await drawShareCard(card, { person: long ? LONG_PERSON : SAMPLE_PERSON, photo, ...(photo || behind === 'sky' ? {} : { style: behind }) })));
      }
      if (live) setDrawn({ behind, urls: made });
    })();
    return () => {
      live = false;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [behind]);
  const urls = drawn.behind === behind ? drawn.urls : [];

  const pick = <T extends string>(value: T, current: T, set: (v: T) => void, label: string) => (
    <button type="button" className={s.option} aria-pressed={value === current} onClick={() => set(value)}>
      {label}
    </button>
  );

  return (
    <main className={s.page}>
      <h1>Share cards</h1>
      <p className={s.note}>Each card is the 1080×1920 picture a member shares to WhatsApp status, with the app’s sky or her own photo behind it.</p>
      <div className={s.controls}>
        <fieldset>
          <legend>Size</legend>
          {pick<Size>('fit', size, setSize, 'Fit to screen')}
          {pick<Size>('actual', size, setSize, 'Actual size, 1080×1920')}
          {pick<Size>('thumb', size, setSize, 'As a status thumbnail')}
        </fieldset>
        <fieldset>
          <legend>Behind it</legend>
          {pick<Behind>('sky', behind, setBehind, 'Each card’s own sky')}
          {pick<Behind>('sunrise', behind, setBehind, 'Sunrise')}
          {pick<Behind>('day', behind, setBehind, 'Day')}
          {pick<Behind>('dusk', behind, setBehind, 'Dusk')}
          {pick<Behind>('bright', behind, setBehind, 'A very bright photo')}
          {pick<Behind>('busy', behind, setBehind, 'A busy photo')}
          {pick<Behind>('dark', behind, setBehind, 'A dark photo')}
        </fieldset>
      </div>
      <div className={size === 'actual' ? s.actual : size === 'thumb' ? s.thumbs : s.grid}>
        {CARDS.map(({ id, name, where }, i) => (
          <figure key={id} className={s.card} data-card={id}>
            <div className={size === 'actual' ? s.scroll : undefined}>
              {urls[i] ? (
                <img src={urls[i]} alt={`${name} share card`} width={1080} height={1920} className={size === 'actual' ? s.full : s.fit} />
              ) : (
                <div className={s.fit} aria-hidden="true" />
              )}
            </div>
            <figcaption>
              <b>{name}</b>
              <span>{where}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </main>
  );
}
