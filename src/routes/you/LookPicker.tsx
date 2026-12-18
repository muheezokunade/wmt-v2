import { useLayoutEffect, useRef, useState } from 'react';
import { useLookChoice } from '../../app/useLookPrayers';
import { useMotion } from '../../lib/motion';
import { lookChoices, looksEnabled, setLookChoice, type LookChoice } from '../../lib/looks';
import section from './You.module.css';
import s from './LookPicker.module.css';

const labels: Record<LookChoice, string> = { plain: 'Plain', dawn: 'Dawn', dusk: 'Dusk', auto: 'Auto' };
const descriptions: Record<LookChoice, string> = {
  plain: 'The original look.',
  dawn: 'Warm light and a sunrise sky.',
  dusk: 'Deep purple and a dusk sky.',
  auto: 'Dawn from Fajr, Dusk from Maghrib.',
};

export function LookPicker() {
  const selected = useLookChoice();
  // UI-MOTION: a highlight that slides to the chosen look (250 ms), in place of each card's own border.
  const motion = useMotion();
  const grid = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    if (!motion || !grid.current) return;
    const place = () => {
      const el = grid.current?.querySelector<HTMLElement>(`[data-choice="${selected}"]`);
      setBox(el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null);
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [motion, selected]);
  if (!looksEnabled) return null;
  return (
    <section className={section.section} aria-labelledby="settings-look">
      <h2 id="settings-look">Look</h2>
      <p className={section.help}>Your choice is saved on this device.</p>
      <div ref={grid} className={s.choices} role="radiogroup" aria-labelledby="settings-look" data-pill={(motion && box) ? '' : undefined}>
        {motion && box && (
          <span className={s.pill} aria-hidden="true" style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h }} />
        )}
        {lookChoices.map((choice) => (
          <label key={choice} className={s.option} data-choice={choice}>
            <input type="radio" name="wmt-look" checked={selected === choice} onChange={() => setLookChoice(choice)} />
            <span className={s.swatch} aria-hidden="true">
              {(choice === 'auto' ? (['dawn', 'dusk'] as const) : [choice]).map((preview) => (
                <span key={preview} className={s.sky} data-look={preview}><i /></span>
              ))}
            </span>
            <span><strong>{labels[choice]}</strong><small>{descriptions[choice]}</small></span>
          </label>
        ))}
      </div>
    </section>
  );
}
