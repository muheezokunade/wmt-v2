import { Link } from 'react-router-dom';
import { PublicPage } from './PublicPage';
import s from './PublicPage.module.css';

// The coach's words show only in a build that has the coach (deploy.yml, LIVE_WORKERS): the page says what the app does that day.
const COACH = Boolean(import.meta.env.VITE_COACH_URL);
const REPORT = import.meta.env.VITE_COACH_REPORT === 'true';

// Carried over from the live notice (wemovetomorrow.com/privacy, effective 12 August 2026) with the
// v2 changes added: 18 and over (DEC-26), family visibility and its consent (DEC-15), email-code and
// Google sign-in, Paystack payments, file retention (01 Engineering Design 9) and the v2 providers.
// This address is linked from Google's sign-in screen: keep it at /privacy.
export function Component() {
  return (
    <PublicPage
      documentTitle="Privacy"
      eyebrow="Your information"
      title="Privacy"
      lead="This notice explains the information WMT uses to run its accountability community, who can see it, and the choices members have."
      meta="Last updated 2 January 2027."
    >
      <h2>Information we collect</h2>
      <h3>Account and profile</h3>
      <p>
        Your name, email address and WhatsApp number; whether you are a brother or a sister (so your buddy is always the same
        gender); your confirmation that you are 18 or over; your time zone; where your prayer times are worked out (the city you
        type, or, if you tap Use my location, your position rounded on your phone to about 1 km, never your exact position); sign-in
        records; your answers in the first 10 days; membership status; and notification preferences. WMT does not use
        passwords: you sign in with a one-time code sent to your email, or with Google.
      </p>
      <h3>Accountability activity</h3>
      <p>
        Goals and their earlier versions, daily tasks and check-ins, day results, streaks, XP, belts, coins, leave days,
        pauses and pause requests (with any photo you add, which only admins see), missed-day items (voice notes, buddy notes, donation proofs), pardons, buddy and family membership, Qur'an
        Circle progress, courses, seasons, weekly reviews and your evening reflections.
      </p>
      <h3>Community content</h3>
      <p>Rants, du'a requests, wins, good deeds, replies, reactions, voice notes, images, reports and moderation records that you choose to submit.</p>
      <h3>Payments</h3>
      <p>
        Your membership plan, payment dates, receipts and references. Card payments are handled by Paystack: WMT never sees or
        stores your full card number. We keep the card type, its last four digits and a reference from Paystack, so your
        renewals can be charged without asking for the card again.
      </p>
      <h3>Technical information</h3>
      <p>
        Security events, device and browser details, error reports, and which devices get your notifications and
        whether they arrived. We need these to keep the service reliable. We keep sign-in codes and
        tokens, phone numbers and private posts out of our logs.
      </p>

      <h2>How we use information</h2>
      <p>
        We use information to create and secure accounts, calculate accountability progress, run buddy, family and community
        features, send the service messages you ask for, process membership payments, prevent abuse, correct errors, support
        members, respond responsibly to safeguarding or emergency situations, and improve reliability. We do not sell member
        information.
      </p>

      <h2>Who can see what</h2>
      <div className={s.callout}>
        <p>
          <strong>Your family sees how your day is going.</strong> The members of your family of ten can see your percentage,
          how many MUST actions you have left once you&apos;re at 80% or more (never which), if you&apos;re paused, and if you
          haven&apos;t ticked for a couple of days. They can&apos;t see your goals or your actions. You agree to this on its own screen
          in your first 10 days, and there is no setting to turn it off. When you leave a family, that family loses access from
          the next day.
        </p>
        <p>
          <strong>Your buddy sees the same, wherever they are.</strong> Your buddy may be in your family, in another family, or
          solo (a member an admin has set to have a buddy and no family). A solo member&apos;s day is seen by their buddy only, and
          a family never sees a solo member, not even their name. An admin can keep a pair when one of you changes family.
        </p>
        <p>
          Your group&apos;s owner and admins can see your day results, percentages and streak, anything you ask them to change
          or pause, and your actions on a day you missed.
        </p>
        <p>
          <strong>The leaderboard.</strong> From 2 January 2027, every member of your group can see, on Community › Leaderboard,
          your name with your exact percentage for a day once it has closed (your own actions), your average for a week or a
          month, your streak, how many days you missed, and that something you owe is overdue (never what or how much). While a
          day is open, members see no names: only how many have started and finished, and where they are themselves.
        </p>
        <p>
          You can hide your name from members in Settings. They then see a letter instead, like “Member A”, with the same
          figures, and the letters are given afresh in each list. Someone who already knows your percentage, such as your
          family, could still tell which one is you. Your group&apos;s owner and admins always see your name and percentage on
          the leaderboard, while the day is open too.
        </p>
        <p>
          Your payments, your email address and your WhatsApp number are for your group&apos;s owner. Admins see only whether
          your membership is active, in its free days, unpaid or paused, never amounts or dates.
        </p>
      </div>
      <ul>
        <li>Your buddy checks on you daily and sees what your family sees, even if you&apos;re in different families or solo.</li>
        <li>
          Voice notes for a missed day (your reflection, or a buddy note you record for your buddy) can be played by every member
          of your group on Community › Voice notes, with your name, the date and, for a buddy note, whose day it was for. So other
          members can tell from them that a day was missed. The screen says so before you record. You can delete your own at any
          time, and a note leaves the page when its author leaves the group. Notes recorded on an older version of the app stay
          with you and the group&apos;s owner and admins.
        </li>
        <li>
          Where your group takes missed-day voice notes on WhatsApp, you send them in its WhatsApp group instead: everyone in that
          WhatsApp group can hear them, and leaving WMT or deleting your account doesn&apos;t remove them from WhatsApp.
        </li>
        <li>
          Community posts are visible to all of WMT or to your family only, as you choose when posting. Anonymous Rant and Du'a
          posts hide your name from members, but not from WMT's moderators. A comment you leave without your name shows nobody in
          the app who wrote it, moderators, admins and the owner included.
        </li>
        <li>
          Your evening reflections are private. They are never visible to admins, and are shared with your family, your buddy
          or a mentor only if you choose to share an entry.
        </li>
        <li>
          Your group&apos;s owner and admins can see accountability records where they need to run the community, confirm
          missed-day items or support you. Payments and what you pay are your group&apos;s owner&apos;s alone. Every admin action
          that changes your records is written to a log that the owner can read.
        </li>
        <li>
          Your WhatsApp number is visible only to you and your group&apos;s owner. An admin can see it one member at a time, when
          they need to reach you, and each time is recorded for the owner.
        </li>
      </ul>

      {COACH && (
        <>
          <h2>The coach</h2>
          <p>
            Plan with me is an optional coach that helps you turn a goal into small daily actions. It&apos;s an AI, and nothing is
            sent to it unless you agree on its own screen first. We&apos;re trying it with a few members first.
          </p>
          <ul>
            <li>
              <strong>What is sent:</strong> what you type to the coach, the areas you pick, the titles of any goals you choose to
              include, and the most actions to suggest, which is lower if you already have many. If you write about your religion
              or your health, that is sent too, so please don&apos;t type names or private health details.
            </li>
            <li>
              <strong>Who gets it:</strong> Anthropic, the company whose AI writes the replies. It&apos;s outside Nigeria. It deletes
              messages within 30 days, except any its safety checks flag, which it can keep for up to 2 years. It can keep the
              scores those checks give for up to 7 years.
            </li>
            <li>
              <strong>What WMT never adds:</strong> your name, email address or phone number, your family or buddy, payments, missed
              or excused days, rants, voice notes or reflections. If you type any of these, we take out the emails, phone numbers
              and links we recognise, and what we recognise about excused days. A name you type is sent.
            </li>
            <li>
              <strong>Who can read it in WMT:</strong> only you see your chats in WMT{REPORT && ', unless you send us an answer'}. Your group&apos;s owner and admins can&apos;t
              open them in the app.
            </li>
            {REPORT && (
              <li>
                <strong>If you tell us an answer isn&apos;t right:</strong> we keep the reason you pick and anything you add, and the coach&apos;s
                answer only if you tick to send it. We don&apos;t send what you typed in the chat, but an answer can repeat it. Only your group&apos;s
                owner can read it, and we don&apos;t show your name. It&apos;s deleted after 30 days, when you stop using the coach, or with your account.
              </li>
            )}
            <li>
              <strong>How long we keep it:</strong> each chat is deleted after 30 days. You can stop at any time from About, on the
              coach&apos;s screen, or from You › Settings: your chats are deleted at once, and we keep only which version you agreed
              to and the dates you agreed and stopped. Copies in our encrypted backups go within 30 days. Goals you saved stay.
            </li>
          </ul>
        </>
      )}

      <h2>Service providers</h2>
      <p>WMT relies on these providers to run the app. They process information only as needed to provide their service and under their own terms.</p>
      <ul>
        <li>Supabase: database and sign-in (data stored in London, UK).</li>
        <li>Cloudflare: hosting the app, storing files such as voice notes and proofs (Western Europe), and running background jobs.</li>
        <li>Brevo: sending sign-in codes and service emails.</li>
        <li>Paystack: membership payments.</li>
        <li>Google: sign-in, only if you choose Continue with Google.</li>
        <li>Sentry: error reports, so we can fix problems.</li>
        <li>
          OpenAI: its ChatGPT runs Moon, the AI assistant that answers WMT&apos;s WhatsApp line. If you message that line, it gets what
          you write there and the name and number WhatsApp shows with it. It&apos;s outside Nigeria. (Added 29 December 2026.)
        </li>
        {COACH && <li>Anthropic: the coach&apos;s replies, only if you agree to use it (outside Nigeria).</li>}
        <li>
          Aladhan: prayer times. We send the city you type and your calculation method or, if you tap Use my location, your
          position rounded on your phone to about 1 km (two decimal places), never your exact position.
        </li>
      </ul>

      <h2>Retention, download and deletion</h2>
      <ul>
        <li>Reflection and buddy voice notes are deleted after 90 days, unless you star them.</li>
        <li>Donation proofs are deleted 90 days after an admin confirms them.</li>
        <li>
          Payment records (payments, receipts, memberships and refunds) are kept for 6 years from the payment date, then
          deleted. If you delete your account before then, we keep them without your name, email or card details.
        </li>
        <li>
          Sign-ups for WMT 2027 or an event, and feedback you send about an event, are kept until you delete your account,
          which also deletes the ones made with its email address. If you don&apos;t have an account, or used another address,
          contact us and we&apos;ll delete them.
        </li>
        <li>
          If you cancel your membership or leave a group, we keep what you did there, so it&apos;s here if you come back. The
          voice note and donation proof limits above still apply. Deleting your account deletes it.
        </li>
        <li>Certificates are kept for as long as WMT exists.</li>
        <li>A rounded position for prayer times is kept until you type a city instead or delete your account.</li>
        <li>Encrypted backups are kept for 30 days.</li>
        <li>Other information is kept while your account is active, and for limited operational, safety, dispute, backup or legal periods afterwards.</li>
      </ul>
      <p>
        You can download your data and delete your account from You › Settings in the app. Some records may be anonymised
        rather than removed where that is needed for financial integrity, safety, or another member's conversation history.
      </p>

      <h2>Age</h2>
      <p>WMT is for adults. You must be 18 or over to join.</p>

      <h2>Security and changes</h2>
      <p>
        We limit who can see each record, keep a record of admin changes, encrypt our backups and watch for problems, but no
        online service can promise absolute security. We will update this page when our practices change and will tell members when an
        update significantly affects their choices.
      </p>
      <p>
        Questions or requests? See <Link to="/contact">Contact</Link>. Our <Link to="/terms">Terms of Service</Link> explain the
        member agreement.
      </p>
    </PublicPage>
  );
}
