import { imageSet } from './imageSet';
import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Landing, SiteNav as Navigation, Footer as SiteFooter } from './Landing';
import { RoutedLinks, type Props } from './WebsiteNavigation';
import { BELTS } from '../../lib/beltDefinitions';
import s from './Website.module.css';

function RouterLink(props: Props) {
  return <Link {...props} />;
}

export function Home() {
  return <RoutedLinks link={RouterLink}><Landing /></RoutedLinks>;
}

export function SiteNav() {
  const { pathname, hash } = useLocation();
  return <RoutedLinks link={RouterLink}><Navigation key={pathname + hash} /></RoutedLinks>;
}

function Footer() {
  return <RoutedLinks link={RouterLink}><SiteFooter /></RoutedLinks>;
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
