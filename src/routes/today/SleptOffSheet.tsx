import { useEffect, useRef } from 'react';
import { Button } from '../../components/ui';
import { WatchHow } from '../../components/HowTo';
import s from './TickSheet.module.css';

/**
 * D-21 (#27, 17 Dec): the honesty question before "I slept off" is spent, in the same bottom sheet
 * as the tick confirmation (D-17). Nothing changes until "Yes, I genuinely slept off"; "Cancel",
 * Escape or a tap outside change nothing. Focus stays in the sheet.
 */
type Props = { dayName: string; busy?: boolean; error?: string | null; onYes: () => void; onNo: () => void };

export function SleptOffSheet({ dayName, busy = false, error = null, onYes, onNo }: Props) {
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

  return (
    <div className={s.backdrop} onClick={onNo}>
      <div
        ref={sheet}
        className={s.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="slept-off-title"
        aria-describedby="slept-off-text"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <span className={s.handle} aria-hidden="true" />
        <h2 id="slept-off-title" tabIndex={-1} className={s.title}>
          Did you genuinely sleep off?
        </h2>
        <p id="slept-off-text" className={s.text}>
          <strong>Allaah is witness to what you say.</strong> You can use “I slept off” once a month. It reopens {dayName} so you can tick it
          as if it were before 11pm. If you get it above 80%, anything still owed for it (voice notes, a donation) is cleared.
        </p>
        {error && (
          <p className={s.text} role="alert">
            {error}
          </p>
        )}
        <div className={s.actions}>
          <Button block disabled={busy} onClick={onYes}>
            Yes, I genuinely slept off
          </Button>
          <Button variant="secondary" block disabled={busy} onClick={onNo}>
            Cancel
          </Button>
        </div>
        {/* HOWTO-VIDEOS: how I slept off works, before spending it. After the buttons. */}
        <WatchHow id="05-i-slept-off" />
      </div>
    </div>
  );
}
