import { lazy, Suspense } from 'react';
import { howTo, lengthLabel, type HowToId } from '../lib/howto';
import { useHowToVideo } from './useHowToVideo';
import s from './HowTo.module.css';

// TODAY-200 (Reviewer, #830 26 Dec 02:56): the video sheet loads when it's opened, so Today's first download doesn't
// carry it. The link itself is drawn at once, so nothing on the page moves.
const HowToSheet = lazy(() => import('./HowToSheet').then((m) => ({ default: m.HowToSheet })));

/** "Watch how (48s)": opens that video in the sheet. One per video on a page. */
export function WatchHow({ id, label, className }: { id: HowToId; label?: string; className?: string }) {
  const { open, show, close } = useHowToVideo();
  const video = howTo(id);
  if (!video) return null;
  return (
    <>
      <button type="button" className={className ?? s.watch} onClick={() => show(id)}>
        <svg className={s.play} width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M8 5v14l11-7z" />
        </svg>
        {label ?? `Watch how (${lengthLabel(video.seconds)})`}
      </button>
      {open?.id === id && <Suspense fallback={null}><HowToSheet id={id} onClose={close} /></Suspense>}
    </>
  );
}
