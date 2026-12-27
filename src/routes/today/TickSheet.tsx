import { useEffect, useRef } from 'react';
import { Button } from '../../components/ui';
import s from './TickSheet.module.css';

/**
 * D-17 (Dec-39): the old app's confirmations, in the v2 bottom-sheet style. Before a tick: "Are you
 * sure? … Allaah sees you"; before an untick: "Uncheck this task?". Nothing changes until "Yes";
 * "Not yet", "Keep it checked", Escape or a tap outside change nothing. Focus stays in the sheet.
 */
type Props = {
  mode: 'tick' | 'untick';
  title: string;
  /** A sister's Excused days (Dec-38): the built-in prayer becomes "remember Allaah at Fajr time". */
  excusedPrayer?: string | null;
  /** PRAYERS-APART: unticking a prayer on a day they stand apart; 'compulsory' when leaving it would miss the day. */
  apartPrayer?: 'compulsory' | 'open' | null;
  onYes: () => void;
  onNo: () => void;
};

export function TickSheet({ mode, title, excusedPrayer, apartPrayer = null, onYes, onNo }: Props) {
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    sheet.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => before?.focus?.();
  }, []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onNo();
      return;
    }
    if (e.key !== 'Tab') return;
    const buttons = [...(sheet.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    if (!buttons.length) return;
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.shiftKey ? (i <= 0 ? buttons.length - 1 : i - 1) : i === buttons.length - 1 ? 0 : i + 1;
    e.preventDefault();
    buttons[next]?.focus();
  }

  const tick = mode === 'tick';
  return (
    <div className={s.backdrop} onClick={onNo}>
      <div
        ref={sheet}
        className={s.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tick-sheet-title"
        aria-describedby="tick-sheet-text"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <span className={s.handle} aria-hidden="true" />
        <h2 id="tick-sheet-title" className={s.title}>
          {tick ? 'Are you sure?' : apartPrayer ? 'Untick this prayer?' : 'Uncheck this task?'}
        </h2>
        <p id="tick-sheet-text" className={s.text}>
          {tick ? (
            <>
              We don&apos;t see what you do in private, but <strong>Allaah sees you</strong>.{' '}
              {excusedPrayer ? (
                <>
                  Did you remember Allaah at <strong>{excusedPrayer} time</strong>?
                </>
              ) : (
                <>
                  Did you complete <strong>{title}</strong> to the required standard?
                </>
              )}
            </>
          ) : (
            <>
              {/* PRAYERS-APART (Reviewer, c681): a prayer is never in the percentage on those days. */}
              {apartPrayer ? (
                <>This will untick <strong>{title}</strong>.{apartPrayer === 'compulsory' && ' If it stays unticked, the day is missed.'}</>
              ) : (
                <>This will remove <strong>{title}</strong> from today&apos;s completed tasks and may lower your percentage.</>
              )}
            </>
          )}
        </p>
        <div className={s.actions}>
          {tick ? (
            <>
              <Button block onClick={onYes}>Yes, Alhamdulillah</Button>
              <Button variant="secondary" block onClick={onNo}>Not yet</Button>
            </>
          ) : (
            // UNTICK-SAFE (Reviewer, #830 26 Dec): "Keep it checked" is the main button, in the place where "Yes, Alhamdulillah"
            // was, so a thumb that taps the same spot again keeps the tick. Unchecking is the quieter button below it.
            <>
              {/* The Reviewer's words for a prayer, from the start date (#830, 27 Dec 20:17). */}
              <Button block onClick={onNo}>{apartPrayer ? 'Keep it ticked' : 'Keep it checked'}</Button>
              <Button variant="secondary" block onClick={onYes}>{apartPrayer ? 'Yes, untick it' : 'Yes, uncheck it'}</Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
