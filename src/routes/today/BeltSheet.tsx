import { useEffect, useRef } from 'react';
import { Button } from '../../components/ui';
import { BELTS, beltByKey, type BeltKey } from '../../lib/belts';
import s from './BeltSheet.module.css';

/**
 * G-04 (07 C10): the one allowed popup. A promotion is celebrated once, the moment the belt is
 * reached; "Alhamdulillah" marks it seen. The certificate comes with G-06.
 */
export function BeltSheet({ belt, onDone }: { belt: BeltKey; onDone: () => void }) {
  const sheet = useRef<HTMLDivElement>(null);
  const info = beltByKey(belt);
  const next = BELTS[BELTS.findIndex((x) => x.name === info.name) + 1];
  useEffect(() => {
    sheet.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, []);
  return (
    <div className={s.backdrop}>
      <div
        ref={sheet}
        className={s.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="belt-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape' || e.key === 'Tab') {
            e.preventDefault();
            if (e.key === 'Escape') onDone();
          }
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
        </div>
      </div>
    </div>
  );
}
