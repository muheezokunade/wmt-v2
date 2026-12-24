import { BELTS } from '../../lib/beltDefinitions';
import { COVERS_SCREEN, imageSet } from './imageSet';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { SiteLink as Link } from './WebsiteNavigation';
import { Footer, SiteNav } from './SiteNav';
import { signedInHere } from '../../lib/auth/storage';
import { beforeLaunch, joinSoon, openingDayCame, useJoinOpen } from '../../lib/joinOpen';
import { NOT_YET, useUpcoming } from '../../lib/publicEvents';
import s from './Website.module.css';


// HOME-JOIN (proposal): a tablet or a laptop, the same width as Website.module.css's min-width: 720px.
const TABLET = '(min-width: 720px)';
const tabletQuery = () => (typeof window.matchMedia === 'function' ? window.matchMedia(TABLET) : null);
function onTabletChange(callback: () => void) {
  const media = tabletQuery();
  media?.addEventListener('change', callback);
  return () => media?.removeEventListener('change', callback);
}
const useTablet = () => useSyncExternalStore(onTabletChange, () => tabletQuery()?.matches ?? false, () => false);

export function BeltProgression() {
  return (
    <ol className={s.belts} aria-label="Belt progression">
      {BELTS.map(({ name, color }) => (
        <li key={name}>
          <span aria-hidden="true" style={{ backgroundColor: color }} />
          {name}
        </li>
      ))}
    </ol>
  );
}

const DAY = [['After Fajr', 'Read Qur’an'], ['After Dhuhr', 'Drink water'], ['After Asr', 'Walk 20 minutes'], ['After Maghrib', 'Study'], ['After Isha', 'Plan tomorrow']] as const;
const DONE = 4;
/** N-133: a sample day in one look: five small tasks, four ticked, so the day counts. */
function SampleDay() {
  return (
    <div className={s.day} role="img" aria-label={`A sample day: ${DONE} of ${DAY.length} tasks ticked, 80%. The day counts.`}>
      <div className={s.ring}>
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="44" />
          <circle className={s.ringDone} cx="50" cy="50" r="44" pathLength="100" strokeDasharray="80 100" />
        </svg>
        <strong>80%</strong>
      </div>
      <ul>
        {DAY.map(([when, what], i) => (
          <li key={when} className={i < DONE ? s.ticked : undefined}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" />{i < DONE && <path d="M7.5 12.5l3 3 6-6.5" />}</svg>
            <span>{what}<small>{when}</small></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const scenes: { title: string; sub: string; art: string; button: string; mine: [string, string] | null; other: string; to: string }[] = [
  {
    title: 'WMT 2027',
    sub: 'Start the year with people who’ll check on you.',
    art: 'hero',
    button: 'Join WMT 2027',
    mine: ['Open Today', '/today'],
    // EVENTS: the next open event (from the database), or no second button when none is open.
    other: '',
    to: '',
  },
  {
    title: 'Every day counts',
    sub: 'Small tasks around your five prayers.\nTick off 80% by 11pm.',
    art: 'day',
    button: 'How it works',
    mine: null,
    other: 'Read the rules',
    to: '/rules',
  },
  {
    title: 'Nine people in your corner',
    sub: 'Your family notices when you go quiet, and celebrates when you win.',
    art: 'family',
    button: 'Join WMT 2027',
    mine: ['See your family', '/community/family'],
    other: 'How families work',
    to: '/how-it-works#families',
  },
  {
    title: 'Earn your belt',
    sub: 'Earn XP each day you show up.\nMove from White to Black.',
    art: 'belt',
    button: 'Join WMT 2027',
    mine: ['See your belt', '/you'],
    other: 'See the belts',
    to: '/how-it-works#belts',
  },
];
function SceneArt({ name, opening }: { name: string; opening: boolean }) {
  const picture = useRef<HTMLPictureElement>(null);
  const [visible, setVisible] = useState(opening || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const section = picture.current?.parentElement;
    if (visible || !section) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setVisible(true);
    }, { threshold: 0.01 });
    observer.observe(section);
    return () => observer.disconnect();
  }, [visible]);

  // Finding 45: on slow data the section shows its small 1x picture, blurred, until the photo is in.
  const [loaded, setLoaded] = useState(false);
  const placeholder = { '--ph': `url(/img/website/${name}-1x.webp)` } as CSSProperties;
  return <picture className={s.art} aria-hidden="true" ref={picture} style={opening || !visible ? undefined : placeholder}>
    {opening && <source media="(min-width: 760px) and (orientation: landscape)" srcSet={imageSet('wide')} sizes="max(100vw, 178vh)" />}
    {visible && <img src={'/img/website/' + name + '-1x.webp'} srcSet={imageSet(name)} sizes={COVERS_SCREEN}
      alt="" loading={opening ? 'eager' : 'lazy'} fetchPriority={opening ? 'high' : 'low'}
      data-loaded={opening || loaded ? '' : undefined}
      ref={(img) => { if (!opening && img?.complete && img.naturalWidth) setLoaded(true); }}
      onLoad={opening ? undefined : () => setLoaded(true)} />}
  </picture>;
}

export function Landing() {
  const events = useUpcoming(1);
  const next = events[0];
  // JOIN-SWITCH: while sign-ups are closed, each scene leads with what someone can do today.
  const { open, closed } = useJoinOpen();
  // N-25: someone signed in on this device is a member already, so no scene asks them to join or shows the price.
  const [member] = useState(signedInHere);
  // HOME-STEADY (#830): on a slow line the answers come after the buttons, and a button that moved put the wrong page under
  // a thumb. So which of the two is first is settled once, from what's known at the start, and the event's place is kept
  // until its answer is in. After the Goal-Setting Night there's usually no event, so no place is kept.
  const [joinFirst] = useState(() => member || open || openingDayCame());
  const tablet = useTablet();
  const joinOnTop = joinFirst || tablet;
  const [keepPlace] = useState(() => beforeLaunch());
  const waiting = keepPlace && events === NOT_YET;
  const eventButton = next
    ? <Link className={open || member ? s.ghost : s.button} to={'/events/' + next.key}>{next.title}</Link>
    : waiting && <span className={s.ghost + ' ' + s.place} aria-hidden="true">Goal-Setting Night</span>;
  useEffect(() => {
    document.title = 'We Move Tomorrow · WMT 2027';
  }, []);
  // HOME-JOIN (proposal): the first scene's buttons sit at the bottom of the screen, so when the event's place goes away the
  // whole block would get shorter and Join would drop by a button. On a tablet or a laptop the block keeps the height it had
  // while the event's place was kept: the room it leaves is at the bottom, under the price line, and Join stays where it is.
  const actions = useRef<HTMLDivElement>(null);
  const [keptHeight, setKeptHeight] = useState<number>();
  useLayoutEffect(() => {
    const block = actions.current;
    if (!tablet) return setKeptHeight(undefined);
    if (!waiting || !block) return;
    // While the place is kept, follow the block's height as the fonts arrive.
    const keep = () => setKeptHeight(block.getBoundingClientRect().height);
    keep();
    if (typeof ResizeObserver !== 'function') return;
    const watch = new ResizeObserver(keep);
    watch.observe(block);
    return () => watch.disconnect();
  }, [tablet, waiting]);
  return (
    <div className={s.site}>
      <main id="main">
        {scenes.map((scene, i) => {
          const Heading = i === 0 ? 'h1' : 'h2';
          return (
            <section
              key={scene.art}
              className={[s.scene, i === 0 ? s.opening : '', scene.art === 'belt' ? s.beltScene : '', scene.art === 'day' ? s.dayScene : ''].filter(Boolean).join(' ')}
              aria-labelledby={'scene-' + i}
            >
              {scene.art !== 'belt' && <SceneArt name={scene.art} opening={i === 0} />}
              {i === 0 && <SiteNav />}
              <div className={s.intro}>
                <Heading id={'scene-' + i}>{scene.title}</Heading>
                <p>{scene.sub}</p>
              </div>
              {scene.art === 'day' && <SampleDay />}
              {scene.art === 'belt' && <BeltProgression />}
              <div
                className={s.actions}
                ref={i === 0 ? actions : undefined}
                style={i === 0 && keptHeight ? { minHeight: keptHeight, alignContent: 'start' } : undefined}
              >
                {/* HOME-JOIN (proposal for Muheez, #830 24 Dec): on a tablet or a laptop the first scene's buttons are one under the
                    other, Join first, so Join never moves whether the event's answer is an event, none, or a failure. Join comes first
                    in the page too, so the keyboard meets them in the order they're seen. */}
                <div className={s.buttons + (i === 0 ? ' ' + s.stack : '') + ((i === 0 && !next && !waiting) || (!open && !member && i > 1) ? ' ' + s.single : '')}>
                  {member && scene.mine && <Link className={s.button} to={scene.mine[1]}>{scene.mine[0]}</Link>}
                  {i === 0 && !joinOnTop && eventButton}
                  {!(member && scene.mine) && (open || i < 2) && (
                    <Link
                      className={!open && i === 0 && next ? s.ghost : s.button}
                      to={i === 1 ? '/how-it-works' : '/join/2027'}
                    >
                      {closed && i !== 1 ? joinSoon() : scene.button}
                    </Link>
                  )}
                  {i === 0 ? joinOnTop && eventButton : (
                    <Link className={s.ghost} to={scene.to}>
                      {scene.other}
                    </Link>
                  )}
                </div>
                {i === 0 && !member && (
                  <small>
                    10 days free from the first day you tick, then ₦5,000 a month
                  </small>
                )}
              </div>
            </section>
          );
        })}
      </main>
      <Footer />
    </div>
  );
}
