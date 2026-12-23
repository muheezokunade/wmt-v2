import { useEffect, useRef } from 'react';
import { Button } from '../../components/ui';
import { BELTS, beltByKey, type BeltKey } from '../../lib/belts';
import { useShareCard } from '../../components/useShareCard';
import { daysWithWmt } from '../../lib/cardData';
import { beltCard } from '../../lib/shareCard';
import s from './BeltSheet.module.css';

/**
 * G-04 (07 C10): the one allowed popup. A promotion is celebrated once, the moment the belt is
 * reached; "Alhamdulillah" marks it seen. The certificate comes with G-06.
 */
export function BeltSheet({ belt, onDone, me }: {
  belt: BeltKey;
  onDone: () => void;
  me?: { spaceId: string; userId: string | null; day: string; xp: number };
}) {
  const { share, sheet: cardSheet } = useShareCard();
  const sheet = useRef<HTMLDivElement>(null);
  const info = beltByKey(belt);
  const next = BELTS[BELTS.findIndex((x) => x.name === info.name) + 1];
  useEffect(() => {
    sheet.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, []);
  // The card's sheet replaces this one while it's open, so only one sheet holds the focus.
  if (cardSheet) return cardSheet;
  return (
    <div className={s.backdrop}>
      <div
        ref={sheet}
        className={s.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="belt-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onDone();
            return;
          }
          // Focus stays in the sheet: Tab cycles its buttons.
          if (e.key !== 'Tab') return;
          const buttons = [...(sheet.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
          const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
          e.preventDefault();
          buttons[(i + (e.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
        }}
      >
        <span className={s.handle} aria-hidden="true" />
        <div className={s.badge} aria-hidden="true">
          <span className={s.belt} style={{ background: info.color }} />
        </div>
        <h2 id="belt-title" className={s.title}>
          {info.name} belt
        </h2>
        <p className={s.text}>
          Alhamdulillah, you&apos;ve reached the {info.name} belt.
          {next ? ` Next: ${next.name} at ${next.xp.toLocaleString('en-GB')} XP.` : ' The highest belt there is.'}
        </p>
        <div className={s.actions}>
          <Button block onClick={onDone}>
            Alhamdulillah
          </Button>
          {/* CARD-02: a card for WhatsApp status. */}
          <Button variant="secondary" block onClick={() => share(async () => beltCard(info.name, { ...me, ...(me ? { daysWithWmt: await daysWithWmt(me.spaceId, me.userId, me.day) } : {}) }))}>
            Share
          </Button>
        </div>
      </div>
    </div>
  );
}
