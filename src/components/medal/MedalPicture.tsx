import { useEffect, useState } from 'react';
import type { Medal } from '../../lib/medals';
import { edgePath } from './shape';
import { picture } from './picture';
import s from './Medal.module.css';

/** The flat drawing: what shows while a picture is taken, where there's no WebGL, and for a medal still ahead. */
export function FlatMedal({ medal }: { medal: Medal }) {
  const { shape, figure, caption, enamel } = medal.design;
  const ahead = !medal.earned;
  return (
    <svg viewBox="0 0 100 100" className={`${s.flat} ${ahead ? s.ahead : ''}`} aria-hidden="true">
      <path d={edgePath(shape)} className={s[medal.design.metal]} />
      <path d={edgePath(shape, 0.9)} className={s.inner} />
      <circle cx="50" cy="50" r={shape === 'star' || shape === 'square' ? 28 : 33} fill={ahead ? 'none' : enamel} className={s.field} />
      <text x="50" y={figure ? 53 : 54} textAnchor="middle" fontSize={figure.length > 4 ? 14 : figure ? 19 : 9}>{figure || caption}</text>
      {figure && <text x="50" y="65" textAnchor="middle" fontSize="7.5">{caption}</text>}
    </svg>
  );
}

/** A still of an earned medal. */
export function MedalPicture({ medal, name, view = 'case' }: { medal: Medal; name: string; view?: 'case' | 'front' | 'back' }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let here = true;
    setSrc(null);
    void picture(medal, name, view).then((url) => { if (here) setSrc(url); });
    return () => { here = false; };
  }, [medal, name, view]);
  // The words are beside it, so the picture itself is decoration.
  return src ? <img src={src} alt="" className={s.still} draggable={false} data-testid="medal-still" /> : <FlatMedal medal={medal} />;
}
