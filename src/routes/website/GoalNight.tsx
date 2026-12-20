import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Footer, SiteNav } from './Landing';
import { imageSet } from './imageSet';
import s from './Website.module.css';

/** GSN-PAGE (Muheez, 19 Dec): Goal-Setting Night, in the home page's scenes: one photo, one line, two buttons. */
const WHATSAPP = 'https://chat.whatsapp.com/GOa5HllIyD5BNxTe30kqNe';
type Action = { label: string; to: string; external?: boolean; download?: boolean };
const scenes: Array<{ title: string; sub: string; art: string; main: Action; other: Action; note?: string }> = [
  {
    title: 'Goal-Setting Night',
    sub: 'Wednesday 30 December · 8:30pm WAT. Online and free.',
    art: 'gsn-hero',
    main: { label: 'Save my seat', to: '/join/2027' },
    other: { label: 'Add to calendar', to: '/goal-setting-night.ics', download: true },
    note: 'One evening to plan your 2027, together.',
  },
  {
    title: 'Look back on 2026',
    sub: 'An honest hour on what worked, what didn’t, and why.',
    art: 'gsn-reflect',
    main: { label: 'Save my seat', to: '/join/2027' },
    other: { label: 'Read our manifesto', to: '/manifesto' },
  },
  {
    title: 'Plan 2027 together',
    sub: 'Set your goals for Faith, Health, Learning and Work, with people setting theirs beside you.',
    art: 'gsn-together',
    main: { label: 'Save my seat', to: '/join/2027' },
    other: { label: 'Join the WhatsApp group', to: WHATSAPP, external: true },
  },
  {
    title: 'Start on 1 January',
    sub: 'Leave with your first week of daily actions, ready to tick.',
    art: 'gsn-dawn',
    main: { label: 'Save my seat', to: '/join/2027' },
    other: { label: 'Add to calendar', to: '/goal-setting-night.ics', download: true },
  },
];

function Art({ name, opening }: { name: string; opening: boolean }) {
  const picture = useRef<HTMLPictureElement>(null);
  const [visible, setVisible] = useState(opening || typeof IntersectionObserver === 'undefined');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const section = picture.current?.parentElement;
    if (visible || !section) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) setVisible(true); }, { threshold: 0.01 });
    observer.observe(section);
    return () => observer.disconnect();
  }, [visible]);
  const placeholder = { '--ph': `url(/img/website/${name}-1x.webp)` } as CSSProperties;
  return <picture className={s.art} aria-hidden="true" ref={picture} style={opening || !visible ? undefined : placeholder}>
    {visible && <img src={'/img/website/' + name + '-1x.webp'} srcSet={imageSet(name)} alt=""
      loading={opening ? 'eager' : 'lazy'} fetchPriority={opening ? 'high' : 'low'}
      data-loaded={opening || loaded ? '' : undefined}
      ref={(img) => { if (!opening && img?.complete && img.naturalWidth) setLoaded(true); }}
      onLoad={opening ? undefined : () => setLoaded(true)} />}
  </picture>;
}

function Go({ action, className }: { action: Action; className?: string }) {
  if (action.external) return <a className={className} href={action.to} target="_blank" rel="noopener noreferrer">{action.label}</a>;
  if (action.download) return <a className={className} href={action.to} download>{action.label}</a>;
  return <Link className={className} to={action.to}>{action.label}</Link>;
}

export function GoalNight() {
  useEffect(() => { document.title = 'Goal-Setting Night · WMT 2027'; }, []);
  return (
    <div className={s.site}>
      <main id="main">
        {scenes.map((scene, i) => {
          const Heading = i === 0 ? 'h1' : 'h2';
          return (
            <section key={scene.art} className={s.scene + ' ' + (i === 0 ? s.opening : '')} aria-labelledby={'gsn-' + i}>
              <Art name={scene.art} opening={i === 0} />
              {i === 0 && <SiteNav />}
              <div className={s.intro}>
                <Heading id={'gsn-' + i}>{scene.title}</Heading>
                <p>{scene.sub}</p>
              </div>
              <div className={s.actions}>
                <div className={s.buttons}>
                  <Go action={scene.main} className={s.button} />
                  <Go action={scene.other} className={s.ghost} />
                </div>
                {scene.note && <small>{scene.note}</small>}
              </div>
            </section>
          );
        })}
      </main>
      <Footer />
    </div>
  );
}
