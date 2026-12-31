# Sign-in emails through Brevo: the record

**Since 24 December, Brevo sends WMT's sign-in codes and service emails, on staging and on production.** Muheez set it up with Claude 1 that evening, and the Reviewer checked both projects (#830, 24 Dec 18:31 and 18:43). Resend is kept as the way back. Nothing in the app changed: only Supabase's four email server fields.

## What was done (24 December)

- **The sending address:** `send.wemovetomorrow.com` is authenticated in Brevo. (**31 December:** so is `wemovetomorrow.com`: the Reviewer asked Brevo itself, and it took two test emails from `info@wemovetomorrow.com`. The email after a payment goes from there: `docs/engineering/payment-email.md`.) Its records were only added, never changed or removed: Brevo's code (TXT), two signing records (CNAME `brevo1` and `brevo2._domainkey.send`), a DMARC for `send` (Brevo wouldn't authenticate without it), and three for Brevo's branding (`mail.send`, `r.mail.send`, `img.mail.send`). Resend's records are still there. Since the copy to Cloudflare (`main-address.md`, part C0) every one is in both places, DNS only; until two days after the nameserver change, any change goes in both.
- **Supabase, both projects:** Host `smtp-relay.brevo.com`, Port `587`, Username Brevo's Login, and a separate SMTP key for each project, pasted by Muheez. The sender (`no-reply@send.wemovetomorrow.com`), its name and every other setting stayed the same.
- **Tested:** one code each to Muheez's Gmail, staging at 18:21 and production at 18:28: delivered, in the inbox.

## The limits

- **Brevo's free plan: 300 emails a day.** Past that, emails aren't refused: Brevo holds them and sends them later, so a code can arrive late, after it has expired, **with no error in the app** ("This email couldn't be sent" won't show). That's why the warning matters.
- **The warning:** the admin home says "Sign-in emails are running low… Ask newcomers to tap Continue with Google: it needs no email" from **210 people** sent a code in 24 hours, and the watchdog emails the team with the same advice (#820, in Friday's version). Before #820 is live, both warn from 70.
- **Supabase's own limit:** 100 sign-in emails an hour on production until #820 is released, then 250 (`supabase/auth.json`, applied with **Actions → Auth email settings → production**). Past it, the app says to wait or use Google.

## Going back to Resend (any time, 2 minutes)

1. Supabase → the project → **Authentication** → **Emails** → **SMTP Settings**.
2. Host `smtp.resend.com`, Port `465`, Username `resend`, and for the Password a Resend API key with sending access (**resend.com** → **API Keys** → **Create API key**). Keep the spare key in a password manager only, never in a chat, a note or GitHub.
3. **Save changes**, then send yourself a code from the app in a private window.
4. Leave Brevo's records in the DNS: they do no harm, and make switching back quick. Privacy names Brevo since Friday's version; if you go back for good, it needs Resend's line again.

## Still to check

- A code to an **Outlook or Yahoo** address, and **typing the code in** to finish signing in (only Gmail was tried, and only the email's arrival).
- **Several sign-ins in a few minutes** (a burst), as on Saturday morning.
- The **"Sent with Brevo"** mark at the bottom of the code email: Brevo's help says the free plan always adds it.
- **Brevo's open tracking** on code emails: the Reviewer suggested switching it off if Brevo allows it for transactional email (Muheez's setting).
- Any **"under review"** notice on the Brevo account: tell Muheez and the Reviewer at once.
- After #820 goes live: **Auth email settings → production**, then the admin home's warning at 210.
