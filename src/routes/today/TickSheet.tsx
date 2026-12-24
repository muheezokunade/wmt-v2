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
  onYes: () => void;
  onNo: () => void;
};

export function TickSheet({ mode, title, excusedPrayer, onYes, onNo }: Props) {
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // The question, not "Yes": Enter pressed twice answered it unread. As every other sheet does (M-08).
    sheet.current?.querySelector<HTMLElement>('h2')?.focus();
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
        <h2 id="tick-sheet-title" tabIndex={-1} className={s.title}>
          {tick ? 'Are you sure?' : 'Uncheck this task?'}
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
              This will remove <strong>{title}</strong> from today&apos;s completed tasks and may lower your percentage.
            </>
          )}
        </p>
        <div className={s.actions}>
          <Button block onClick={onYes}>
            {tick ? 'Yes, Alhamdulillah' : 'Yes, uncheck it'}
          </Button>
          <Button variant="secondary" block onClick={onNo}>
            {tick ? 'Not yet' : 'Keep it checked'}
          </Button>
        </div>
      </div>
    </div>
  );
}
