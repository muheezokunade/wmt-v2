import { Link, useLocation } from 'react-router-dom';
import { PublicPage } from './PublicPage';
import s from './PublicPage.module.css';
import { PRAYERS_APART_FROM, PRAYERS_COMPULSORY, SOLAH_WORDS_FROM, prayersApartFor, withRulesDay } from '../../lib/prayersApart';

// Carried over from the live terms (wemovetomorrow.com/terms, effective 6 July 2026) with the v2
// changes added: 18 and over (DEC-26), family visibility (DEC-15), trial and renewal (DEC-20),
// blocked days (DEC-21), leaving, which costs nothing (NO-EXIT-CHARGE, 22 Dec; it replaced DEC-23's early-exit charge) and pause (DEC-24; PAUSE-REQUEST, 21 Dec: an admin approves it).
// Numbers are the WMT Space defaults (07 App Spec C1, C5, C6, C19).
// This address is linked from Google's sign-in screen: keep it at /terms.
export function Component() {
  // PRAYERS-APART: from the start date the five prayers stand on their own (lib/prayersApart). Before it, as it was.
  // Opened from Welcome, by the day their rules version is recorded for (?day, as private.covenant_version).
  const { search } = useLocation();
  const apart = prayersApartFor(search);
  const updated = apart ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${PRAYERS_COMPULSORY ? PRAYERS_APART_FROM : SOLAH_WORDS_FROM}T12:00:00Z`)) : '31 December 2026';
  return (
    <PublicPage
      documentTitle="Terms"
      eyebrow="Member agreement"
      title="Terms of Service"
      lead="WMT is a community built on honest commitments, mutual respect and responsible use of its accountability tools."
      meta={`Last updated ${updated}.`}
    >
      <h2>Joining WMT</h2>
      <p>
        You must be 18 or over, give accurate account information, keep access to your email or Google account secure, and
        complete the set-up, including the commitment, where you agree to{' '}
        <Link to={withRulesDay('/rules', search)}>our rules</Link>. We record when you agreed and which version of the rules you agreed to.
      </p>

      <h2>Accountability commitments</h2>
      <p>
        WMT calculates your progress from the tasks and check-ins you record. You are responsible for choosing honest,
        measurable commitments and recording them truthfully. The main rules for the WMT community are:
      </p>
      <ul>
        <li>Your days start counting the day after you accept the rules. If you were already a WMT member before 2027, your days count as before.</li>
        {apart && !PRAYERS_COMPULSORY ? (
          <li>
            A day counts when, by its closing time (11pm for WMT, in your own time zone), you have completed your group&apos;s
            daily standard (80% for WMT) of your own tasks. Missing a task you marked as MUST makes it a missed day. You tick
            your five daily prayers too, after you pray each one. They aren&apos;t part of that standard, and leaving one
            unticked doesn&apos;t make the day missed.
          </li>
        ) : apart ? (
          <li>
            A day counts when, by its closing time (11pm for WMT, in your own time zone), you have ticked all five daily prayers
            that are due that day and completed your group&apos;s daily standard (80% for WMT) of your own tasks. The prayers
            aren&apos;t part of that standard. Leaving a due prayer unticked, or missing a task you marked as MUST, makes it a
            missed day.
          </li>
        ) : (
          <li>A day counts when you complete your group's daily standard (80% for WMT) of that day's tasks by its closing time (11pm for WMT, in your own time zone). Missing a task you marked as MUST makes it a missed day.</li>
        )}
        <li>
          After a missed day, three things are due: a reflection voice note of at least 5 minutes by 9am the next morning, a
          2-minute voice note from your buddy by 9am, and a ₦5,000 donation to a charity of your choice, with proof, by 11pm on
          the third day after the missed day. Each is confirmed by an admin.
        </li>
        <li>You can clear your own voice note with 100 coins, or the donation with 50 coins. A buddy's voice note can't be cleared with coins.</li>
        <li>While anything is overdue, you can't tick tasks.</li>
        <li>
          I slept off: once a calendar month you can reopen one missed day and tick it as if it were before 11pm. If you get the
          day above 80%{apart ? (PRAYERS_COMPULSORY ? ' (all its due prayers ticked, and above 80% of your own tasks)' : ' (of your own tasks)') : ''}, anything still owed for it is cleared and any coins you paid to clear it come back. At exactly 80% the
          day counts as met, but what&apos;s owed for it is still owed. Your buddy is told, and an unused one doesn&apos;t carry
          over to the next month.
        </li>
        <li>
          <Link to={withRulesDay('/rules', search)}>Our rules</Link> explain leave (days off you book ahead) and pardons (your buddy asks for a missed day
          to be forgiven). Comeback mode puts up to 3 actions first for 3 days; everything else still counts. A support plan pairs you
          with a mentor.
        </li>
      </ul>
      <p>
        Streaks, XP, belts, coins, missed-day items, buddy duties, pardons, leave and membership follow the rules in force for
        the date concerned. They are community mechanisms, not money, employment benefits or professional judgements. Coins
        cannot be bought or exchanged for money.
      </p>

      <h2>Your family</h2>
      <p>
        You'll be part of a family of ten, unless an admin sets you as solo: a buddy and no family. Your family and your buddy can see your daily percentage and whether you&apos;re keeping up, but not your goals or actions, as the{' '}
        <Link to="/privacy">Privacy notice</Link> explains. Your buddy is always the same gender as you.
      </p>
      <p>
        Your group's leaderboard shows each member's name and percentage once a day has closed, with their streak and missed
        days. You can hide your name: members then see a letter instead, and your group's owner and admins still see your name.
      </p>

      <h2>Membership and payment</h2>
      <ul>
        <li>After your first 10 days, WMT has an administrative fee of ₦5,000 a month to keep the platform and community running. It is separate from donations.</li>
        <li>Your first 10 days are to see if the WMT community is where you want to be. They start at your first check-in, and no card is needed. From day 8 we'll ask whether you want to stay.</li>
        <li>
          Where WMT offers them, you can choose a 3, 6 or 12-month plan instead of paying monthly. It&apos;s one payment, at the
          price shown before you pay, and covers that many months. If you&apos;re already paying monthly, you move to it from your
          next payment: nothing is charged early.
        </li>
        <li>Your first month starts the day you pay or, if you pay before or during your 10 days, when they end. It then renews on the same date each month. Card payments renew automatically through Paystack; if you pay by transfer or USSD, you'll get a link to renew.</li>
        <li>If a renewal doesn't go through, we try again 1 and 3 days later. You can pay until 11pm on the 5th day after it was due; after that, ticking pauses until the fee is paid.</li>
        <li>
          Every day on which ticking is paused, whether by an overdue item or an unpaid fee, counts as a missed day. If an
          overdue item paused it, only the first missed day asks for voice notes and a donation. The days after it, while ticking
          is still paused, add nothing more. If only an unpaid fee paused it, those days ask for no voice notes and no donation.
        </li>
        <li>Donations for missed days go to charity, not to WMT.</li>
      </ul>

      <h2>Pausing and leaving</h2>
      <div className={s.callout}>
        <p>
          <strong>Leaving is free.</strong> You can cancel on any plan, and there is no charge for it. You keep your access to the
          end of the period you&apos;ve paid for, and no more card payments are taken. What you&apos;ve already paid isn&apos;t refunded.
        </p>
      </div>
      <ul>
        <li>You can ask an admin to pause your membership for 1 to 30 days, starting tomorrow at the earliest, for all your actions or some of them. Until an admin approves, your actions count as normal.</li>
        <li>While fully paused, your streak is frozen, no XP or coins are earned, and your family seat is held. On a partial pause, the paused actions don&apos;t count and the rest count as normal. From 1 January 2027, a new pause doesn&apos;t move your fee date: your membership fee is still due while you&apos;re paused. In your first 10 days, if you haven&apos;t paid yet, a full pause moves the end of those days.</li>
      </ul>

      <h2>Community conduct</h2>
      <h3>Be respectful</h3>
      <p>Do not harass, threaten, impersonate, shame, exploit, discriminate against, or expose another member's private information.</p>
      <h3>Post responsibly</h3>
      <p>Only upload content you have the right to share. Do not post unlawful, deceptive, sexually explicit, malicious or dangerous content.</p>
      <h3>Protect access</h3>
      <p>Do not probe, scrape, disrupt, bypass permissions, automate abuse, or try to reach another member's data.</p>
      <h3>Use support routes</h3>
      <p>Report suspected errors, harmful content or unfair outcomes through WMT support rather than retaliating against another member.</p>

      <h2>Moderation and account action</h2>
      <p>
        WMT may hide or remove content, restrict features, pause obligations, deactivate an account or end membership when needed
        to keep the community safe, protect the service, respond to inactivity or comply with the law. Where practical, you may
        ask for a decision to be reviewed. Serious safety or security risks may need immediate action.
      </p>

      <h2>Availability and corrections</h2>
      <p>
        We work to keep WMT reliable, but the service may be interrupted or contain errors. WMT may correct calculation,
        notification, coin, XP, missed-day, streak, membership or display errors using audited records. Please report a
        suspected error promptly. WMT is not a substitute for medical, legal, financial, mental-health or religious professional
        advice.
      </p>

      <h2>Your content and privacy</h2>
      <p>
        You keep ownership of the content you create. You give WMT the limited permission needed to store, display, moderate,
        process and deliver it through the features you choose. Our <Link to="/privacy">Privacy notice</Link> explains how
        information is handled.
      </p>

      <h2>Ending your account and changes to these terms</h2>
      <p>
        You can delete your account from You › Settings in the app. Some records may be kept or anonymised for safety, financial
        integrity, disputes, backups or another member's conversation history. We may update these terms as WMT changes and will
        give notice of material changes.
      </p>
      <p>
        Questions? See <Link to="/contact">Contact</Link>.
      </p>
    </PublicPage>
  );
}
