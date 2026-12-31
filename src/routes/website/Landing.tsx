import { BELTS } from '../../lib/beltDefinitions';
import { COVERS_SCREEN, imageSet } from './imageSet';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { SiteLink as Link } from './WebsiteNavigation';
import { Footer, SiteNav } from './SiteNav';
import { signedInHere } from '../../lib/auth/storage';
import { beforeLaunch, joinSoon, openingDayCame, useJoinOpen } from '../../lib/joinOpen';
import { NOT_YET, useUpcoming } from '../../lib/publicEvents';
import s from './Website.module.css';
import { everyDayLine } from '../../lib/prayersApart';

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
/** The five prayers evenly along the day's arc, Fajr to Isha. */
const ARC = [[20, 160], [63.9, 54], [170, 10], [276.1, 54], [320, 160]] as const;
/** N-133: a sample day in one look: five small tasks along the day's arc, four ticked, so the day counts. */
function SampleDay() {
  return (
    <div className={s.day} role="img" aria-label={`A sample day: ${DONE} of ${DAY.length} tasks ticked, 80%. The day counts.`}>
      <div className={s.arc}>
        <svg viewBox="0 -8 340 186" aria-hidden="true">
          <defs>
            <linearGradient id="home-arc" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#ffe08a" /><stop offset="1" stopColor="#ffc904" /></linearGradient>
          </defs>
          <path className={s.arcRest} d="M20 160A150 150 0 0 1 320 160" />
          <path className={s.arcDone} d="M20 160A150 150 0 0 1 276.1 54" stroke="url(#home-arc)" />
          {ARC.map(([x, y], i) => (
            <g key={x} transform={`translate(${x} ${y})`} className={i < DONE ? s.arcTicked : s.arcNext}>
              <circle r="13" />
              {i < DONE && <path d="M-5 .5l3.5 3.5 6.5-7.5" />}
            </g>
          ))}
        </svg>
        <p><strong>80%</strong><span>This day counts</span></p>
      </div>
      <ul>
        {DAY.map(([when, what], i) => (
          <li key={when} className={i < DONE ? s.ticked : undefined}><span>{what}</span><small>{when}</small></li>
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
    sub: '',   // everyDayLine(), at the time the page is drawn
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
  const [keepPlace] = useState(() => beforeLaunch());
  const waiting = keepPlace && events === NOT_YET;
  const eventButton = next
    ? <Link className={open || member ? s.ghost : s.button} to={'/events/' + next.key}>{next.title}</Link>
    : waiting && <span className={s.ghost + ' ' + s.place} aria-hidden="true">Goal-Setting Night</span>;
  useEffect(() => {
    document.title = 'We Move Tomorrow · WMT 2027';
  }, []);
  return (
    <div className={`${s.site} ${s.home}`}>
      <main id="main">
        {scenes.map((scene, i) => {
          const Heading = i === 0 ? 'h1' : 'h2';
          return (
            <section
              key={scene.art}
              className={[s.scene, i === 0 ? s.opening : '', scene.art === 'belt' ? s.beltScene : '', scene.art === 'day' ? s.dayScene : ''].filter(Boolean).join(' ')}
              aria-labelledby={'scene-' + i}
            >
              {scene.art !== 'belt' && scene.art !== 'day' && <SceneArt name={scene.art} opening={i === 0} />}
              {i === 0 && <SiteNav />}
              <div className={s.intro}>
                <Heading id={'scene-' + i}>{scene.title}</Heading>
                <p>{scene.title === 'Every day counts' ? everyDayLine() : scene.sub}</p>
              </div>
              {scene.art === 'day' && <SampleDay />}
              {scene.art === 'belt' && <BeltProgression />}
              <div className={s.actions}>
                <div className={s.buttons + ((i === 0 && !next && !waiting) || (!open && !member && i > 1) ? ' ' + s.single : '')}>
                  {member && scene.mine && <Link className={s.button} to={scene.mine[1]}>{scene.mine[0]}</Link>}
                  {i === 0 && !joinFirst && eventButton}
                  {!(member && scene.mine) && (open || i < 2) && (
                    <Link
                      className={!open && i === 0 && next ? s.ghost : s.button}
                      to={i === 1 ? '/how-it-works' : '/join/2027'}
                    >
                      {closed && i !== 1 ? joinSoon() : scene.button}
                    </Link>
                  )}
                  {i === 0 ? joinFirst && eventButton : (
                    <Link className={s.ghost} to={scene.to}>
                      {scene.other}
                    </Link>
                  )}
                </div>
                {i === 0 && !member && (
                  <small>
                    Take 10 days to see if WMT is where you want to be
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
