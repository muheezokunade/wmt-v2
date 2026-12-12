import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { SiteLink as Link } from './WebsiteNavigation';
import { Logo } from '../../components/Logo';
import { BELTS } from '../../lib/beltDefinitions';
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
function MenuSheet() {
  const [open, setOpen] = useState(false);
  const { pathname, hash } = useLocation();
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [pathname, hash]);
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
            <Link to="/signin">Sign in</Link>
          </nav>
          <Link to="/join/2027" className={s.menuJoin}>Join WMT 2027</Link>
        </div>
      )}
    </div>
  );
}

export function SiteNav() {
  return (
    <header className={s.nav}>
      <Link to="/" aria-label="We Move Tomorrow home">
        <Logo height={44} variant="coloured" alt="" />
      </Link>
      <nav className={s.links} aria-label="Website">
        <NavLinks />
      </nav>
      <Link to="/signin" className={s.signIn}>Sign in</Link>
      <MenuSheet />
    </header>
  );
}
function Footer() {
  return (
    <footer className={s.footer}>
      <p>One day. One goal. One another.</p>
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
const scenes = [
  {
    title: 'WMT 2027',
    sub: 'Start the year with people who’ll check on you.',
    art: 'hero',
    button: 'Join WMT 2027',
    other: 'Goal-Setting Night',
    to: '/about#goal-setting-night',
  },
  {
    title: 'Every day counts',
    sub: 'Small tasks around your five prayers. Hit 80% by 11pm.',
    art: 'day',
    button: 'How it works',
    other: 'Read the rules',
    to: '/rules',
  },
  {
    title: 'Ten people in your corner',
    sub: 'Your Buddy Family notices when you go quiet, and celebrates when you win.',
    art: 'family',
    button: 'Join WMT 2027',
    other: 'How families work',
    to: '/how-it-works#families',
  },
  {
    title: 'Earn your belt',
    sub: 'XP for every day you show up. Medals for every season you finish.',
    art: 'belt',
    button: 'Join WMT 2027',
    other: 'See the belts',
    to: '/how-it-works#belts',
  },
];
const imageSet = (name: string) =>
  '/img/website/' + name + '-1x.webp 1x, /img/website/' + name + '-2x.webp 2x';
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
    {opening && <source media="(min-width: 760px) and (orientation: landscape)" srcSet={imageSet('wide')} />}
    {visible && <img src={'/img/website/' + name + '-1x.webp'} srcSet={imageSet(name)}
      alt="" loading={opening ? 'eager' : 'lazy'} fetchPriority={opening ? 'high' : 'low'}
      data-loaded={opening || loaded ? '' : undefined}
      ref={(img) => { if (!opening && img?.complete && img.naturalWidth) setLoaded(true); }}
      onLoad={opening ? undefined : () => setLoaded(true)} />}
  </picture>;
}

export function Home() {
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
              className={s.scene + ' ' + (i === 0 ? s.opening : '')}
              aria-labelledby={'scene-' + i}
            >
              <SceneArt name={scene.art} opening={i === 0} />
              {i === 0 && <SiteNav />}
              <div className={s.intro}>
                <Heading id={'scene-' + i}>{scene.title}</Heading>
                <p>{scene.sub}</p>
              </div>
              <div className={s.actions}>
                <div className={s.buttons}>
                  <Link
                    className={s.button}
                    to={i === 1 ? '/how-it-works' : '/join/2027'}
                  >
                    {scene.button}
                  </Link>
                  <Link className={s.ghost} to={scene.to}>
                    {scene.other}
                  </Link>
                </div>
                {i === 0 && (
                  <small>
                    10 days free from your first check-in, then ₦5,000 a month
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
const info: Record<string, { title: string; body: ReactNode }> = {
  about: {
    title: 'About We Move Tomorrow',
    body: (
      <>
        <p>
          We Move Tomorrow is a Muslim accountability community for showing up
          in faith, health, learning and work.
        </p>
        <h2 id="goal-setting-night">Goal-Setting Night</h2>
        <p>
          Wednesday 30 December 2026 at 8pm WAT. Bring one thing you want to
          change, and we’ll help you turn it into a plan you can start.
        </p>
      </>
    ),
  },
  'how-it-works': {
    title: 'How it works',
    // UI audit finding 44: one section per idea, each with its photo and two lines of copy.
    body: (
      <>
        <InfoSection photo="day" title="Your day" id="day">
          Choose small daily actions across faith, health, learning and work.
          Tick them off around your prayers and aim for 80% by 11pm.
        </InfoSection>
        <InfoSection photo="family" title="Buddy families" id="families">
          Your family has ten members. One buddy checks in with you, and your
          family notices when you go quiet.
        </InfoSection>
        <InfoSection photo="wide" title="Seasons" id="seasons">
          Work on one goal with your family during a shared challenge, then
          look back at what helped.
        </InfoSection>
        <InfoSection photo="belt" title="Belts" id="belts">
          Earn XP for showing up and move from White to Black.
          <span className={s.belts} role="img" aria-label="White, Yellow, Green, Blue, Brown and Black belts">
            {BELTS.map((b) => <span key={b.name} style={{ background: b.color }} />)}
          </span>
        </InfoSection>
      </>
    ),
  },
  rules: {
    title: 'Our rules',
    body: (
      <>
        <h2>What counts</h2>
        <p>Reach 80% by the lock and complete your non-negotiable actions.</p>
        <h2>When a day is missed</h2>
        <p>
          Send a five-minute reflection by 9am. Your buddy sends a two-minute
          check-in. Give ₦5,000 to a charity of your choice and upload proof
          within 72 hours.
        </p>
        <h2>When life happens</h2>
        <p>
          Book leave before you need it. Your buddy can sponsor a pardon for a
          missed day.
        </p>
        <p>
          <Link to="/terms">Read the membership terms</Link>
        </p>
      </>
    ),
  },
};
function InfoSection({ photo, title, id, children }: { photo: string; title: string; id: string; children: ReactNode }) {
  return (
    <section className={s.infoSection} aria-labelledby={id}>
      <img className={s.infoPhoto} src={'/img/website/' + photo + '-1x.webp'} srcSet={imageSet(photo)} alt="" loading="lazy" />
      <h2 id={id}>{title}</h2>
      <p>{children}</p>
    </section>
  );
}

export function Info() {
  const { pathname, hash } = useLocation();
  const page = pathname.slice(1);
  const content = info[page ?? ''] ?? info.about!;
  useEffect(() => {
    document.title = content.title + ' · WMT';
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [content.title, hash]);
  return (
    <div className={s.site}>
      <SiteNav />
      <main id="main" className={s.info}>
        <h1>{content.title}</h1>
        {content.body}
        <Link className={s.button} to="/join/2027">
          Join WMT 2027
        </Link>
      </main>
      <Footer />
    </div>
  );
}
