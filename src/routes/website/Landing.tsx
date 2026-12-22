import { BELTS } from '../../lib/beltDefinitions';
import { COVERS_SCREEN, imageSet } from './imageSet';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { SiteLink as Link } from './WebsiteNavigation';
import { Logo } from '../../components/Logo';
import { signedInHere } from '../../lib/auth/storage';
import { joinSoon, useJoinOpen } from '../../lib/joinOpen';
import { useUpcoming } from '../../lib/publicEvents';
import s from './Website.module.css';

const nav = [
  ['How it works', '/how-it-works'],
  ['Families', '/how-it-works#families'],
  ['Seasons', '/how-it-works#seasons'],
  ['Belts', '/how-it-works#belts'],
  ['Rules', '/rules'],
] as const;
function NavLinks() {
  return (
    <>
      {nav.map(([label, to]) => (
        <Link key={label} to={to}>
          {label}
        </Link>
      ))}
    </>
  );
}
/**
 * UI audit 6 Dec, finding 11: on a phone the menu is a full-screen sheet (56px rows, a 44px close
 * button, and Join pinned at the bottom), not a small floating box of links.
 */
function MenuSheet({ member, join }: { member: boolean; join: boolean }) {
  const [open, setOpen] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);
  return (
    <div className={s.menu}>
      <button type="button" className={s.menuButton} aria-expanded={open} aria-controls="site-menu" onClick={() => setOpen(true)}>
        Menu
      </button>
      {open && (
        <div id="site-menu" className={s.menuSheet} role="dialog" aria-modal="true" aria-label="Menu">
          <div className={s.menuTop}>
            <Logo height={36} variant="black" alt="We Move Tomorrow" />
            <button ref={close} type="button" className={s.menuClose} aria-label="Close menu" onClick={() => setOpen(false)}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <nav className={s.menuRows} aria-label="Website menu">
            {nav.map(([label, to]) => (
              <Link key={label} to={to}>{label}</Link>
            ))}
            {!member && <Link to="/signin">Sign in</Link>}
          </nav>
          {member
            ? <Link to="/today" className={s.menuJoin}>Open Today</Link>
            : <Link to="/join/2027" className={s.menuJoin}>{join ? 'Join WMT 2027' : joinSoon()}</Link>}
        </div>
      )}
    </div>
  );
}

export function SiteNav() {
  const { open: join } = useJoinOpen();
  const [member] = useState(signedInHere);
  return (
    <header className={s.nav}>
      <Link to="/" aria-label="We Move Tomorrow home">
        <Logo height={44} variant="coloured" alt="" />
      </Link>
      <nav className={s.links} aria-label="Website">
        <NavLinks />
      </nav>
      {/* EVENTS (onboarding): a new person always sees how to sign up. 21 Dec (a member): someone already
          signed in on this device sees the way back to Today instead of Join and Sign in. */}
      {member ? (
        <Link to="/today" className={s.joinNav}>Open Today</Link>
      ) : (
        <>
          <Link to="/join/2027" className={s.joinNav}>{join ? 'Join WMT' : joinSoon().replace('December', 'Dec')}</Link>
          <Link to="/signin" className={s.signIn}>Sign in</Link>
        </>
      )}
      <MenuSheet member={member} join={join} />
    </header>
  );
}
export function Footer({ tagline = true }: { tagline?: boolean }) {
  return (
    <footer className={s.footer}>
      {tagline && <p>One day. One goal. One another.</p>}
      <nav aria-label="Footer">
        <Link to="/about">About</Link>
        <Link to="/how-it-works">How it works</Link>
        <Link to="/rules">Rules</Link>
        <Link to="/how-it-works#seasons">Seasons</Link>
        <Link to="/contact">Help</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
      </nav>
    </footer>
  );
}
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
    sub: 'Small tasks around your five prayers. Tick off 80% by 11pm.',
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
    sub: 'Earn XP each day you show up. Move from White to Black.',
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
  const [next] = useUpcoming(1);
  // JOIN-SWITCH: while sign-ups are closed, each scene leads with what someone can do today.
  const { open } = useJoinOpen();
  // N-25: someone signed in on this device is a member already, so no scene asks them to join or shows the price.
  const [member] = useState(signedInHere);
  useEffect(() => {
    document.title = 'We Move Tomorrow · WMT 2027';
  }, []);
  return (
    <div className={s.site}>
      <main id="main">
        {scenes.map((scene, i) => {
          const Heading = i === 0 ? 'h1' : 'h2';
          return (
            <section
              key={scene.art}
              className={[s.scene, i === 0 ? s.opening : '', scene.art === 'belt' ? s.beltScene : ''].filter(Boolean).join(' ')}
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
              <div className={s.actions}>
                <div className={s.buttons + ((i === 0 && !next) || (!open && !member && i > 1) ? ' ' + s.single : '')}>
                  {member && scene.mine && <Link className={s.button} to={scene.mine[1]}>{scene.mine[0]}</Link>}
                  {!member && !open && i === 0 && next && <Link className={s.button} to={'/events/' + next.key}>{next.title}</Link>}
                  {!(member && scene.mine) && (open || i < 2) && (
                    <Link
                      className={!open && i === 0 && next ? s.ghost : s.button}
                      to={i === 1 ? '/how-it-works' : '/join/2027'}
                    >
                      {open || i === 1 ? scene.button : joinSoon()}
                    </Link>
                  )}
                  {i === 0 ? (open || member) && next && (
                    <Link className={s.ghost} to={'/events/' + next.key}>
                      {next.title}
                    </Link>
                  ) : (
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
