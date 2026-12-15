import { PublicPage } from './PublicPage';
import s from './PublicPage.module.css';

// Public WMT support contacts (Muheez, 15 Dec): WhatsApp is the Muheez AI (Moon) line.
const whatsapp = 'https://wa.me/2348060811164';
const email = 'info@wemovetomorrow.com';

export function Component() {
  return (
    <PublicPage
      documentTitle="Contact"
      eyebrow="Get in touch"
      title="Contact WMT"
      lead="You don’t need to be a member to ask a question. Reach the WMT team on WhatsApp or by email."
    >
      <div className={s.channels}>
        <a href={whatsapp.startsWith('https://') ? whatsapp : undefined}>
          <strong>Message us on WhatsApp</strong>
          {whatsapp.startsWith('[') && <span>{whatsapp}</span>}
        </a>
        <a href={email.includes('@') ? 'mailto:' + email : undefined}>
          <strong>Email us</strong>
          <span>{email}</span>
        </a>
      </div>
      <h2>Members</h2>
      <p>
        Message the WMT admin team in the official WMT community on WhatsApp, or ask your Buddy Family lead to pass your
        question on. For anything about your account, payments, a missed day or your data, the admins can look up your records
        and help.
      </p>
      <h2>Privacy and data requests</h2>
      <p>
        To get a copy of your data or delete your account, use You › Settings in the app. For any other privacy request, contact
        the admin team as above and say it is a privacy request.
      </p>
    </PublicPage>
  );
}
