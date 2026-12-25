import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '../../components/ui';
import { VoiceNotePlayer } from '../../components/ui/VoiceNotePlayer';
import { ChevronIcon } from '../../components/ui/icons';
import { communityMedia } from '../../lib/files';
import type { CommunityAttachment } from '../../lib/community';
import s from './Feed.module.css';

type Load = (post: string, n: number) => Promise<Blob>;

/** A Rant's voice note, loaded when the reader asks, or its photos (Dec-54: up to 4), which load by themselves. */
export function PostMedia({ post, kind, count = 1, load = communityMedia, shape }: {
  post: string;
  kind: CommunityAttachment;
  count?: number;
  load?: Load;
  /** RANTS-PAGE: the frame's width over height (from the first photo, 1.91 to 0.8), held before it loads; a tap opens the
   *  whole photo. Without it, the feed's 4:5 frames as before. */
  shape?: number;
}) {
  return kind === 'post_image'
    ? <Photos post={post} total={Math.min(4, Math.max(1, count))} load={load} shape={shape} />
    : <Voice post={post} load={load} />;
}

function Voice({ post, load }: { post: string; load: Load }) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');

  useEffect(() => {
    if (!blob) return;
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);

  async function open() {
    setStatus('loading');
    try {
      setBlob(await load(post, 0));
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  if (url) return <div className={s.media}><VoiceNotePlayer src={url} label="voice rant" /></div>;
  return (
    <>
      <Button variant="secondary" disabled={status === 'loading'} onClick={() => void open()}>
        {status === 'loading' ? 'Opening…' : 'Load voice rant'}
      </Button>
      {status === 'error' && <p role="status">This attachment couldn’t be opened.</p>}
    </>
  );
}

/** 4:5 photos, side by side. Swipe, use the arrow keys or, with a mouse, the arrows on the photo. */
function Photos({ post, total, load, shape }: { post: string; total: number; load: Load; shape?: number }) {
  const track = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const [moved, setMoved] = useState(false);
  // Where the last key press is heading, so quick presses add up while the photo is still sliding.
  const aim = useRef(0);
  const settle = useRef<number>();
  useEffect(() => () => window.clearTimeout(settle.current), []);

  function go(n: number) {
    const el = track.current;
    if (!el) return;
    aim.current = Math.min(total - 1, Math.max(0, n));
    el.scrollTo({ left: aim.current * el.clientWidth });
  }
  function onScroll() {
    const el = track.current;
    if (!el?.clientWidth) return;
    const n = Math.min(total - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
    if (n !== current) {
      setCurrent(n);
      setMoved(true);
    }
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => { aim.current = n; }, 150);
  }
  /** The mouse arrows hand focus to the photos, because an arrow disappears at either end. */
  function press(n: number) {
    track.current?.focus({ preventScroll: true });
    go(n);
  }
  function onKeyDown(event: KeyboardEvent) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    go(aim.current + step);
  }

  if (total === 1) {
    return <div className={s.photos}><Photo post={post} n={0} alt="Photo attached to this Rant" load={load} shape={shape} /></div>;
  }
  return (
    <div className={s.photos}>
      <div className={s.stage}>
        <div ref={track} className={s.track} role="group" aria-roledescription="carousel" tabIndex={0}
          aria-label={`${total} photos. Use the left and right arrow keys to move between them.`}
          onScroll={onScroll} onKeyDown={onKeyDown}>
          {Array.from({ length: total }, (_, n) => (
            <Photo key={n} post={post} n={n} alt={`Photo ${n + 1} of ${total}`} load={load} shape={shape} />
          ))}
        </div>
        <span className={s.badge} aria-hidden="true">{current + 1}/{total}</span>
        {current > 0 && (
          <button type="button" className={`${s.arrow} ${s.back}`} tabIndex={-1} aria-label="Previous photo" onClick={() => press(current - 1)}>
            <ChevronIcon />
          </button>
        )}
        {current < total - 1 && (
          <button type="button" className={`${s.arrow} ${s.next}`} tabIndex={-1} aria-label="Next photo" onClick={() => press(current + 1)}>
            <ChevronIcon />
          </button>
        )}
      </div>
      <div className={s.dots} aria-hidden="true">
        {Array.from({ length: total }, (_, n) => <span key={n} data-current={n === current || undefined} />)}
      </div>
      <span className={s.said} aria-live="polite">{moved ? `Photo ${current + 1} of ${total}` : ''}</span>
    </div>
  );
}

/** One photo in its 4:5 frame. It starts loading when part of the frame is on screen, so a later photo waits for a swipe. */
function Photo({ post, n, alt, load, shape }: { post: string; n: number; alt: string; load: Load; shape?: number }) {
  const [whole, setWhole] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const loader = useRef(load);
  loader.current = load;
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  const [attempt, setAttempt] = useState(0);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (seen || !frame.current) return;
    // Above zero, because a frame that only touches the edge of the screen counts as "intersecting".
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting && entry.intersectionRatio > 0)) setSeen(true);
    }, { threshold: [0, 0.01] });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [seen]);

  useEffect(() => {
    if (!seen) return;
    let live = true;
    let objectUrl = '';
    setFailed(false);
    loader.current(post, n).then((blob) => {
      if (!live) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => { if (live) setFailed(true); });
    return () => {
      live = false;
      setUrl('');
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [seen, attempt, post, n]);

  return (
    <div ref={frame} className={s.frame} aria-busy={seen && !url && !failed}
      style={shape ? { aspectRatio: String(shape), width: '100%', maxHeight: '50vh', height: 'auto', borderRadius: 16 } : undefined}>
      {failed ? (
        <div className={s.failed}>
          <p role="status">This attachment couldn’t be opened.</p>
          <Button variant="secondary" onClick={() => setAttempt(attempt + 1)}>Try again</Button>
        </div>
      ) : url ? (
        shape ? (
          <>
            <button type="button" className={s.wholeOpen} aria-label={`${alt}: open the whole photo`} onClick={() => setWhole(true)}>
              <img src={url} alt={alt} onError={() => setFailed(true)} />
            </button>
            {whole && (
              <div className={s.whole} role="dialog" aria-modal="true" aria-label={alt} onClick={() => setWhole(false)}
                onKeyDown={(e) => { if (e.key === 'Escape') setWhole(false); }}>
                <img src={url} alt={alt} />
                <button type="button" className={s.wholeClose} autoFocus onClick={() => setWhole(false)}>Close</button>
              </div>
            )}
          </>
        ) : <img src={url} alt={alt} onError={() => setFailed(true)} />
      ) : (
        <span className={s.said}>{alt}, loading</span>
      )}
    </div>
  );
}
