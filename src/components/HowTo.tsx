import { createPortal } from 'react-dom';
import { Sheet } from './ui/Sheet';
import { howTo, howToFiles, lengthLabel, type HowToId } from '../lib/howto';
import { useHowToVideo } from './useHowToVideo';
import s from './HowTo.module.css';

/**
 * HOWTO-VIDEOS (#27, Reviewer 19 Dec): the player is a plain <video>: inline on iPhone, the browser's own controls,
 * nothing loaded until play (preload="none"), the poster, English subtitles on by default so it can be watched
 * without sound, and no autoplay. useHowToVideo opens it through ?video=<id>.
 */
export function HowToSheet({ id, onClose }: { id: HowToId; onClose: () => void }) {
  const video = howTo(id);
  if (!video) return null;
  const files = howToFiles(video.id);
  // A portal, so it sits above another sheet (I slept off) and outside the page's stacking. Keys and taps stop
  // here, so closing the video doesn't also close a sheet underneath.
  return createPortal(
    <div onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} data-howto={video.id}>
      <Sheet title={video.title} onClose={onClose} closeLabel="Close">
        <video
          className={video.admins ? s.video : `${s.video} ${s.wide}`}
          src={files.video}
          poster={files.poster}
          controls
          playsInline
          preload="none"
          aria-label={`How-to video: ${video.title}`}
        >
          <track kind="subtitles" src={files.subtitles} srcLang="en" label="English" default />
        </video>
        <p className={s.meta}>{lengthLabel(video.seconds)} · subtitles on</p>
      </Sheet>
    </div>,
    document.body,
  );
}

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
      {open?.id === id && <HowToSheet id={id} onClose={close} />}
    </>
  );
}
