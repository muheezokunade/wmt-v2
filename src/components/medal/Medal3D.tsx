import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Medal } from '../../lib/medals';
import { createRenderer, type MedalRenderer } from './renderer';
import { MedalPicture } from './MedalPicture';
import { lettersReady, sides } from './picture';
import s from './Medal.module.css';

const FRONT = -0.22;
/** Slower than this for each frame, over the opening turn, and it's a still instead. */
const SLOW_FRAME_MS = 70;
const prefersStill = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * One medal to turn with a finger, the arrow keys or the button. It makes one turn as it opens, then keeps still:
 * nothing is drawn unless it's moving. With Reduce motion, without WebGL, or on a phone that can't keep up, it's a
 * still of each side and the button swaps them.
 */
export function Medal3D({ medal, name }: { medal: Medal; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [still, setStill] = useState(prefersStill);
  const [ready, setReady] = useState(false);
  const [showing, setShowing] = useState<'front' | 'back'>('front');
  // Where it is, where it's heading, and how it was let go. Outside React: it changes every frame.
  const move = useRef({ yaw: FRONT, pitch: 0.1, target: FRONT, speed: 0, held: false, thrown: false, raf: 0, last: 0, x: 0, y: 0, frames: [] as number[], judged: false });
  const renderer = useRef<MedalRenderer | null>(null);

  const step = useCallback((now: number) => {
    const m = move.current;
    m.raf = 0;
    if (!renderer.current) return;
    const gap = m.last ? now - m.last : 16;
    const dt = Math.min(0.05, gap / 1000);
    m.last = now;
    if (!m.judged && gap > 0) {
      m.frames.push(gap);
      if (m.frames.length >= 24) {
        m.judged = true;
        const middle = [...m.frames].sort((a, b) => a - b)[12]!;
        if (middle > SLOW_FRAME_MS) { setStill(true); return; }
      }
    }
    if (!m.held) {
      // Thrown: it runs on, slowing down, then a soft spring brings the nearest side round.
      if (m.thrown && Math.abs(m.speed) > 1.2) {
        m.yaw += m.speed * dt;
        m.speed *= Math.exp(-1.9 * dt);
        m.target = FRONT + Math.round((m.yaw + m.speed * 0.25 - FRONT) / Math.PI) * Math.PI;
      } else {
        m.thrown = false;
        m.speed += (34 * (m.target - m.yaw) - 9 * m.speed) * dt;
        m.yaw += m.speed * dt;
      }
      m.pitch += (0.1 - m.pitch) * (1 - Math.exp(-5 * dt));
    }
    renderer.current.draw(m.yaw, m.pitch);
    setShowing(Math.cos(m.yaw) >= 0 ? 'front' : 'back');
    const settled = !m.held && Math.abs(m.target - m.yaw) < 0.002 && Math.abs(m.speed) < 0.01 && Math.abs(m.pitch - 0.1) < 0.002;
    if (settled || m.held) m.last = 0; else m.raf = requestAnimationFrame(step);
  }, []);
  const wake = useCallback(() => { const m = move.current; if (!m.raf) m.raf = requestAnimationFrame(step); }, [step]);

  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const changed = () => { if (query.matches) setStill(true); };
    query?.addEventListener?.('change', changed);
    return () => query?.removeEventListener?.('change', changed);
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (still || !element) return;
    let gone = false;
    const m = move.current;
    const size = () => {
      const px = Math.round(element.clientWidth * Math.min(2, window.devicePixelRatio || 1));
      if (px && element.width !== px) { element.width = element.height = px; if (renderer.current) wake(); }
    };
    const lost = (e: Event) => { e.preventDefault(); if (!gone) setStill(true); };
    element.addEventListener('webglcontextlost', lost);
    const watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(size);
    watcher?.observe(element);
    void lettersReady().then(() => {
      if (gone) return;
      size();
      const made = createRenderer(element);
      if (!made) { setStill(true); return; }
      const art = sides(medal, name);
      made.set(medal.design, art.front, art.back);
      renderer.current = made;
      // One turn as it opens.
      Object.assign(m, { yaw: FRONT - 2 * Math.PI, target: FRONT, speed: 4, thrown: false, pitch: 0.1, last: 0, frames: [], judged: false });
      setReady(true);
      wake();
    });
    return () => {
      gone = true;
      element.removeEventListener('webglcontextlost', lost);
      watcher?.disconnect();
      cancelAnimationFrame(m.raf);
      m.raf = 0;
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, [medal, name, still, wake]);

  function turnOver() {
    if (still) { setShowing((now) => (now === 'front' ? 'back' : 'front')); return; }
    const m = move.current;
    m.target += Math.PI;
    wake();
  }
  function onKeyDown(e: KeyboardEvent) {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by || still) return;
    e.preventDefault();
    move.current.target += by * Math.PI;
    wake();
  }
  function down(e: PointerEvent<HTMLCanvasElement>) {
    if (!renderer.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    Object.assign(move.current, { held: true, speed: 0, x: e.clientX, y: e.clientY, last: 0, judged: true });
  }
  function drag(e: PointerEvent<HTMLCanvasElement>) {
    const m = move.current;
    if (!m.held) return;
    const across = ((e.clientX - m.x) / e.currentTarget.clientWidth) * 3.6;
    m.yaw += across;
    m.pitch = Math.max(-0.5, Math.min(0.6, m.pitch + ((e.clientY - m.y) / e.currentTarget.clientWidth) * 1.6));
    // How fast it's going when it's let go, smoothed over the last few moves.
    const at = e.timeStamp;
    const dt = Math.max(0.008, (at - (m.last || at - 16)) / 1000);
    m.speed = m.speed * 0.6 + (across / dt) * 0.4;
    Object.assign(m, { x: e.clientX, y: e.clientY, last: at });
    wake();
  }
  function release(e: PointerEvent<HTMLCanvasElement>) {
    const m = move.current;
    if (!m.held) return;
    m.held = false;
    // Held still before letting go: it isn't thrown.
    if (e.timeStamp - m.last > 90) m.speed = 0;
    m.speed = Math.max(-18, Math.min(18, m.speed));
    m.thrown = Math.abs(m.speed) > 1.2;
    m.target = FRONT + Math.round((m.yaw - FRONT) / Math.PI) * Math.PI;
    m.last = 0;
    wake();
  }

  const describe = showing === 'front' ? `${medal.title} medal, front` : `${medal.title} medal, back. Engraved: ${medal.title}, ${name}`;
  return (
    <div className={s.stage}>
      <div className={s.frame} tabIndex={still ? undefined : 0} role="img" aria-label={describe} onKeyDown={onKeyDown}>
        {still ? <MedalPicture medal={medal} name={name} view={showing} /> : (
          <canvas ref={canvas} className={`${s.canvas} ${ready ? s.ready : ''}`} data-testid="medal-3d" data-showing={showing}
            onPointerDown={down} onPointerMove={drag} onPointerUp={release} onPointerCancel={release} />
        )}
      </div>
      <span className={s.shadow} aria-hidden="true" />
      <button type="button" className={s.turn} onClick={turnOver}>Turn it over</button>
    </div>
  );
}
