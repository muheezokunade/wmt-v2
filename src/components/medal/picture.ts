import type { Medal } from '../../lib/medals';
import { medalDay } from '../../lib/medals';
import { back, front, type Side } from './art';
import { createRenderer, type MedalRenderer } from './renderer';

/**
 * Stills of medals, taken with the same light as the one that turns. One small hidden WebGL canvas takes them all,
 * because phones allow only a few. Null where there's no WebGL; the caller then shows the flat drawing.
 */
const PX = 360;
let studio: { canvas: HTMLCanvasElement; renderer: MedalRenderer } | null | undefined;
const taken = new Map<string, Promise<string | null>>();

export function sides(medal: Medal, name: string): { front: Side; back: Side } {
  return {
    front: front(medal.design),
    back: back(medal.design, { title: medal.title, name, day: medal.earned ? medalDay(medal.earned.on) : '', code: medal.earned?.code ?? '' }),
  };
}

/** The app's letters, so the first medal isn't drawn in the phone's own. */
export async function lettersReady(): Promise<void> {
  try { await document.fonts?.load('800 48px "Manrope Variable"'); } catch { /* Drawn in the phone's own letters. */ }
}

/** `view`: the front for the case, or either side for the still that stands in for the 3D one. */
export function picture(medal: Medal, name: string, view: 'case' | 'front' | 'back'): Promise<string | null> {
  const d = medal.design;
  const key = view === 'back' ? `back:${medal.id}:${name}` : `${view}:${d.shape}:${d.emblem}:${d.metal}:${d.enamel}:${d.figure}`;
  let shot = taken.get(key);
  if (!shot) {
    shot = take(medal, name, view).catch(() => null);
    taken.set(key, shot);
  }
  return shot;
}

let queue: Promise<unknown> = Promise.resolve();
function take(medal: Medal, name: string, view: 'case' | 'front' | 'back'): Promise<string | null> {
  const next = queue.then(async () => {
    await lettersReady();
    // Between medals the page can answer a tap.
    await new Promise((done) => setTimeout(done));
    if (studio === undefined) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = PX;
      const renderer = createRenderer(canvas);
      studio = renderer ? { canvas, renderer } : null;
    }
    if (!studio) return null;
    const art = sides(medal, name);
    studio.renderer.set(medal.design, art.front, art.back);
    studio.renderer.draw(view === 'back' ? Math.PI + 0.22 : view === 'case' ? -0.32 : -0.22, 0.1);
    return studio.canvas.toDataURL('image/png');
  });
  queue = next.catch(() => undefined);
  return next;
}
