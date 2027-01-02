import { imageSet } from './imageSet';
import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BeltProgression, Landing } from './Landing';
import { RoutedLinks } from './WebsiteNavigation';
import { RouterLink, WebsitePage } from './WebsitePage';
import { MANIFESTO_TITLE, ManifestoText } from '../manifesto/ManifestoText';
import { useUpcoming } from '../../lib/publicEvents';
import { eventWhen } from '../../lib/eventWhen';
import s from './Website.module.css';
import e from './EventPage.module.css';
import { JoinLink } from './JoinLink';
import { EXCUSED_LINE, PRAYERS_COMPULSORY, prayersApartFor, prayersApartNow, withRulesDay } from '../../lib/prayersApart';

export function Home() {
  return <RoutedLinks link={RouterLink}><Landing /></RoutedLinks>;
}

/** EVENTS: the next one to three open events, from the database. Nothing when none is open. */
function Upcoming() {
  const events = useUpcoming(3);
  if (events.length === 0) return null;
  return (
    <>
      <h2 id="upcoming">Upcoming</h2>
      <ul className={e.upcoming}>
        {events.map((event) => (
          <li key={event.key}>
            <Link to={'/events/' + event.key}>{event.title}</Link>
            <span>{eventWhen(event.starts_at)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

// LIFE-FIRST (Muheez, 25 Dec): Muheez's own words: the 10 days are to see if WMT is where they want to be; the fee is an administrative fee, said once.
const PRICE = 'Your first 10 days are to see if the WMT community is where you want to be. After that, there’s an administrative fee of ₦5,000 a month to keep the platform and community running.';

const info: Record<string, { title: string; small?: string; price?: boolean; wide?: boolean; body: ReactNode }> = {
  about: {
    title: 'We Move Tomorrow',
    small: 'About',
    // LIFE-FIRST: About has no price.
    price: false,
    body: (
      <>
        <p>
          We Move Tomorrow is a Muslim accountability community for showing up
          in faith, health, learning and work.
        </p>
        <img className={s.band} src="/img/website/family-1x.webp" srcSet={imageSet('family')} sizes="(min-width: 720px) 626px, 100vw" alt="" />
        <h2>What we do</h2>
        <WhatWeDo />
        <h2>Who you do it with</h2>
        <p>
          You join a family of up to ten, and one of them is your buddy. If you miss a day, your buddy checks on you.
        </p>
        <h2>What we believe</h2>
        <p>Reasons don’t change results. We name the reason, then we move anyway.</p>
        <p>
          <Link to="/manifesto">Read our manifesto</Link>
        </p>
        <Upcoming />
      </>
    ),
  },
  'how-it-works': {
    title: 'How it works',
    price: true,
    wide: true,
    // UI audit finding 44: one section per idea, each with its photo and two lines of copy.
    body: (
      <>
        <ol className={s.three}>
          <li>Pick your daily actions.</li>
          <li>Tick them off by 11pm.</li>
          <li>Your family of up to ten keeps you going.</li>
        </ol>
        <InfoSection photo="day" title="Your day" id="day">
          <YourDay />
        </InfoSection>
        <InfoSection photo="family" title="Families" id="families">
          Your family has ten members. One buddy checks in with you, and your
          family notices when you go quiet.
        </InfoSection>
        <InfoSection photo="wide" title="Seasons" id="seasons">
          Work on one goal with your family during a shared challenge, then
          look back at what helped.
        </InfoSection>
        <section className={s.infoSection} aria-labelledby="belts">
          <h2 id="belts">Belts</h2>
          <p>Earn XP for showing up and move from White to Black.</p>
          <BeltProgression />
        </section>
      </>
    ),
  },
  rules: {
    title: 'Our rules',
    body: (
      <>
        <h2>What counts</h2>
        <WhatCounts />
        <p>Your first day starts the day after you accept the rules. Until then, nothing counts against you.</p>
        <h2>If you miss a day</h2>
        <ol className={s.steps}>
          <li><strong>You send a 5-minute voice note</strong> by 9am the next morning, about what happened and what you’ll change.</li>
          <li><strong>Your buddy sends a 2-minute voice note</strong> by 9am too, to check on you.</li>
          <li><strong>You give ₦5,000 to a charity you choose</strong> and upload the proof within 72 hours. It goes to the charity, not to WMT.</li>
        </ol>
        <p>If yours is late, you can’t tick anything until it’s done, and the days you can’t tick are missed too. Only the first missed day asks for voice notes and a donation. The same goes for your buddy and their note.</p>
        <h2>If you need a break</h2>
        <p>
          You get one day off a month, called a leave day. Book it before the day comes. If you missed a day for a good
          reason, your buddy can ask for it to be forgiven.
        </p>
        <p>
          For a hard stretch, ask an admin for a pause of 1 to 30 days, for all your actions or just some, and say why.
          Until it’s approved, your actions count as normal.
        </p>
        <p>
          Goals change in the month-end window. Outside it, ask an admin to
          change or delete an action, with a reason; an approved change starts
          the next day.
        </p>
        <p>
          <TermsLink />
        </p>
      </>
    ),
  },
};
function InfoSection({ photo, title, id, children }: { photo: string; title: string; id: string; children: ReactNode }) {
  return (
    <section className={s.infoSection + ' ' + s.pair} aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <img className={s.infoPhoto} data-photo={photo} src={'/img/website/' + photo + '-1x.webp'} srcSet={imageSet(photo)} sizes="(min-width: 720px) 460px, 100vw" alt="" loading="lazy" />
      <p>{children}</p>
    </section>
  );
}

/** JOIN-SWITCH: says when sign-ups open while they're closed. */
export function Info() {
  const { pathname, hash } = useLocation();
  const page = pathname.slice(1).replace(/\/$/, '');
  const content = info[page ?? ''] ?? info.about!;
  useEffect(() => {
    document.title = (content.small ? content.small + ' ' : '') + content.title + ' · WMT';
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [content.small, content.title, hash]);
  return (
    <WebsitePage wide={content.wide}>
      <h1>{content.small && <small>{content.small} </small>}{content.title}</h1>
      {content.body}
      {content.price && <p className={s.price}>{PRICE}</p>}
      <JoinLink className={s.button} />
    </WebsitePage>
  );
}

/** MAN-01: the manifesto on the website, linked from About. */
export function ManifestoPage() {
  useEffect(() => {
    document.title = MANIFESTO_TITLE + ' · WMT';
  }, []);
  return (
    // Its own last line is the website's, so the footer doesn't say it again.
    <WebsitePage tagline={false}>
      <ManifestoText level={1}>
        <JoinLink className={s.button} />
      </ManifestoText>
    </WebsitePage>
  );
}

/*
 * PRAYERS-APART: from the start date (lib/prayersApart), the five prayers stand on their own and the 80% is your own
 * actions. Before it, and while no date is set, the words are exactly as they were.
 */
function WhatWeDo() {
  return prayersApartNow() ? (
    <p>
      Each member prays the five daily prayers and picks small daily actions around them. A day counts when {PRAYERS_COMPULSORY
        ? 'all five prayers are ticked and at least 80% of your own actions by 11pm.' : 'you tick at least 80% of your own actions by 11pm.'}
    </p>
  ) : (
    <p>
      Each member picks small daily actions and ticks them off around the five prayers. A day counts at 80% by 11pm.
    </p>
  );
}

function YourDay() {
  return prayersApartNow() ? (
    <>
      Your five prayers come first: tick each one after you pray it. Around them, choose small daily actions across
      faith, health, learning and work, and tick off at least 80% of them by 11pm. {EXCUSED_LINE}
    </>
  ) : (
    <>
      Choose small daily actions across faith, health, learning and work.
      Tick them off around your prayers. Aim for at least 80% by 11pm.
    </>
  );
}

/** Our rules' link to Terms keeps the day Welcome passed (?day), so both pages say the same. */
function TermsLink() {
  const { search } = useLocation();
  return <Link className={s.termsLink} to={withRulesDay('/terms', search)}>Read the membership terms</Link>;
}

/** Our rules, opened from Welcome's rulebook by way of Terms, go by the day the rules version is recorded for (?day). */
function WhatCounts() {
  const { search } = useLocation();
  return prayersApartFor(search) ? (
    <>
    {PRAYERS_COMPULSORY ? (
    <p>
      A day counts when you tick <strong>all five daily prayers</strong> that are due and at least <strong>80%</strong>{' '}
      of your own actions by <strong>11pm</strong>. The prayers aren’t part of the 80%: they stand on their own. Some
      actions you mark as MUST. Leave a prayer or a MUST unticked and the day is missed.
    </p>
    ) : (
    <p>
      A day counts when you tick at least <strong>80%</strong> of your own actions by <strong>11pm</strong>. Some actions
      you mark as MUST. Leave a MUST unticked and the day is missed. Tick your <strong>five daily prayers</strong> too,
      after you pray each one. They aren’t part of the 80%, and leaving one unticked doesn’t make the day missed.
    </p>
    )}
    <p>{EXCUSED_LINE}</p>
    </>
  ) : (
    <p>
      A day counts when you tick off at least <strong>80%</strong> of that day’s actions by <strong>11pm</strong>.
      Some actions you mark as MUST. Miss one of those and the day is missed.
    </p>
  );
}
