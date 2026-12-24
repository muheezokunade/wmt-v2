/**
 * #830 (24 Dec): a double tap on "Use 100 coins instead" opened the sheet that asks, and answered it: its own button comes up
 * under the finger. So a quick second tap on the same spot does nothing when what's under it is no longer what was tapped:
 * a sheet that has just opened or closed, the next step, the next card. The same button can be tapped as fast as anyone likes.
 */
/** A phone's own double tap is up to about 350. Someone ticking fast, the next row just where "Yes" was, is slower than this. */
const QUICK_MS = 400;
const SPOT_PX = 24;

type Tap = { on: Element | null; x: number; y: number; at: number };

const tapped = (target: EventTarget | null) =>
  (target instanceof Element ? (target.closest('button, a, label, input, select, textarea, summary, [role="button"]') ?? target) : null);

export function ignoreSecondTaps() {
  let last: Tap | null = null;
  /** Where the finger went down. */
  let down: Element | null = null;
  let ignore = false;
  window.addEventListener('pointerdown', (e) => {
    const on = down = tapped(e.target);
    const again = last !== null && e.timeStamp - last.at < QUICK_MS && Math.abs(e.clientX - last.x) < SPOT_PX && Math.abs(e.clientY - last.y) < SPOT_PX;
    ignore = again && on !== last!.on;
    // PROBE ONLY: every pair of taps on one spot, within 1.5 s, on two different controls.
    const near = last !== null && e.timeStamp - last.at < 1500 && Math.abs(e.clientX - last.x) < SPOT_PX && Math.abs(e.clientY - last.y) < SPOT_PX && on !== last.on;
    if (near) {
      const name = (el: Element | null) => (el?.getAttribute('aria-label') || el?.textContent || el?.tagName || '').trim().replace(/[^A-Za-z0-9]+/g, '-').slice(0, 30);
      void fetch(`/__near/${Math.round(e.timeStamp - last!.at)}/${ignore ? 'IGNORED' : 'counted'}/${name(last!.on)}/${name(on)}${location.pathname}`, { keepalive: true }).catch(() => undefined);
    }
    // While they go on tapping, it's still the first thing they tapped that they mean.
    last = { on: ignore ? last!.on : on, x: e.clientX, y: e.clientY, at: e.timeStamp };
  }, true);
  // A finger that scrolled didn't tap anything (Claude 9).
  window.addEventListener('pointercancel', () => { last = null; }, true);
  window.addEventListener('click', (e) => {
    // No `detail`: a key or a screen reader, not a finger.
    if (e.detail === 0) return;
    // Or the button went while the finger was on it, and the tap landed on the one that took its place.
    if (!ignore && (!down || down.isConnected)) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
}
