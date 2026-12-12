import { useEffect, useState } from 'react';
import { seasonCard, type SeasonStandings } from '../../lib/seasons';
import { beltCard, drawShareCard, monthCard, perfectDayCard, streakCard, wrappedCard, type ShareCard } from '../../lib/shareCard';
import s from './ShareCards.module.css';

/**
 * /dev/share-cards (and /dev/share): every G-11 share card as the 1080×1920 PNG a member shares,
 * with sample data and edge cases, in the colours the app uses now ("mint") or an ivory candidate
 * for the acceptance test's "ivory style" (Reviewer, 12 Dec). Nothing talks to Supabase.
 */
export const IVORY = '#f8f4ea';

const season = (title: string, points: number, place: number) =>
  seasonCard({
    season: { id: 'dev', title, rule: null, starts_on: '2027-01-01', ends_on: '2027-03-31' },
    days_left: 0,
    families: [],
    top_members: [],
    me: { place, points },
  } as unknown as SeasonStandings);

const CARDS: { name: string; where: string; card: ShareCard }[] = [
  { name: 'Perfect day', where: 'Today, after a perfect day', card: perfectDayCard('2027-03-10', 8) },
  { name: 'Streak, 7 days', where: 'Today, at 7, 30, 100 and 365 days', card: streakCard(7) },
  { name: 'Streak, 365 days', where: 'Today', card: streakCard(365) },
  { name: 'Belt', where: 'Belt sheet → Share', card: beltCard('Green', 'Blue', 9000) },
  { name: 'Belt, the highest', where: 'Belt sheet → Share (longest belt name, no next belt)', card: beltCard('Black') },
  { name: 'Month', where: 'Month review → Share my month', card: monthCard('September', 22, 30, 4, 3, 4) },
  { name: 'Wrapped', where: 'Wrapped → Share', card: wrappedCard(2027, 280, 330, 41, 64) },
  { name: 'Wrapped, four figures', where: 'Wrapped, a member here since the old app', card: wrappedCard(2030, 1204, 1461, 210, 380) },
  { name: 'Season', where: 'Season page → Share my season', card: season('Ramadan push', 210, 3) },
  { name: 'Season, long title', where: 'Season page, a long season title', card: season('Staging check season 2026-12-11 · 3e7a908c', 1240, 12) },
];

type Look = 'mint' | 'ivory';
type Size = 'fit' | 'actual';

export function Component() {
  const [look, setLook] = useState<Look>('mint');
  const [size, setSize] = useState<Size>('fit');
  const [urls, setUrls] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    let made: string[] = [];
    const cards = CARDS.map(({ card }) => (look === 'ivory' ? { ...card, tint: IVORY } : card));
    void Promise.all(cards.map(drawShareCard)).then((blobs) => {
      made = blobs.map((b) => URL.createObjectURL(b));
      if (live) setUrls(made);
    });
    return () => {
      live = false;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [look]);

  const pick = <T extends string>(value: T, current: T, set: (v: T) => void, label: string) => (
    <button type="button" className={s.option} aria-pressed={value === current} onClick={() => set(value)}>
      {label}
    </button>
  );

  return (
    <main className={s.page}>
      <h1>Share cards (G-11)</h1>
      <p className={s.note}>
        Each card is the 1080×1920 (9:16) image a member shares to WhatsApp status. &ldquo;Mint&rdquo; is how the app
        draws them today; &ldquo;Ivory&rdquo; tries <code>{IVORY}</code> behind every card for the acceptance test&apos;s
        ivory style. The real cards don&apos;t change until that&apos;s decided.
      </p>
      <div className={s.controls}>
        <fieldset>
          <legend>Colours</legend>
          {pick<Look>('mint', look, setLook, 'Mint (now)')}
          {pick<Look>('ivory', look, setLook, `Ivory ${IVORY}`)}
        </fieldset>
        <fieldset>
          <legend>Size</legend>
          {pick<Size>('fit', size, setSize, 'Fit to screen')}
          {pick<Size>('actual', size, setSize, 'Actual size, 1080×1920')}
        </fieldset>
      </div>
      <div className={size === 'fit' ? s.grid : s.actual}>
        {CARDS.map(({ name, where }, i) => (
          <figure key={name} className={s.card}>
            <div className={size === 'actual' ? s.scroll : undefined}>
              {urls[i] ? (
                <img src={urls[i]} alt={`${name} share card`} width={1080} height={1920} className={size === 'fit' ? s.fit : s.full} />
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
