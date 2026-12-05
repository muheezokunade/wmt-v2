import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Logo } from '../../components/Logo';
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
export function SiteNav() {
  return (
    <header className={s.nav}>
      <Link to="/" aria-label="We Move Tomorrow home">
        <Logo height={44} variant="coloured" alt="" />
      </Link>
      <nav className={s.links} aria-label="Website">
        <NavLinks />
      </nav>
      <Link to="/signin">Sign in</Link>
      <details className={s.menu}>
        <summary>Menu</summary>
        <nav className={s.links} aria-label="Website menu">
          <NavLinks />
        </nav>
      </details>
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

  return <picture className={s.art} aria-hidden="true" ref={picture}>
    {opening && <source media="(min-width: 760px) and (orientation: landscape)" srcSet={imageSet('wide')} />}
    {visible && <img src={'/img/website/' + name + '-1x.webp'} srcSet={imageSet(name)}
      alt="" loading={opening ? 'eager' : 'lazy'} fetchPriority={opening ? 'high' : 'low'} />}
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
    body: (
      <>
        <p>
          Choose small daily actions across faith, health, learning and work.
          Check them off around your prayers and aim for 80% by 11pm.
        </p>
        <h2 id="families">Buddy families</h2>
        <p>
          Your family has ten members. One buddy checks in with you and your
          family notices when you go quiet.
        </p>
        <h2 id="seasons">Seasons</h2>
        <p>
          Work on one goal with your family during a shared challenge and review
          what helped you make progress.
        </p>
        <h2 id="belts">Belts</h2>
        <p>
          Earn XP for showing up and move through White, Yellow, Green, Blue,
          Brown and Black.
        </p>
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
