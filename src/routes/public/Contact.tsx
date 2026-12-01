import { PublicPage } from './PublicPage';

export function Component() {
  return (
    <PublicPage
      documentTitle="Contact"
      eyebrow="Get in touch"
      title="Contact WMT"
      lead="The quickest way to reach the WMT team depends on whether you're already a member."
    >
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
      <h2>Not a member yet</h2>
      <p>Join through the current WMT season page, or ask a member to invite you.</p>
    </PublicPage>
  );
}
