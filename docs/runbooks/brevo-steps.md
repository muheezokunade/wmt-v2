# Sign-in emails through Brevo: the steps for Muheez

**Why:** on 29 December, the morning WMT moves to v2, about 230 people sign in on one day. About half of the 31 on production used an email code (Reviewer's count, 23 Dec), so that day needs about 125 to 140 code emails. Resend's free plan sends 100 a day. **Brevo's free plan sends 300**, enough even if all 230 use a code (276). It costs nothing.

**What changes:** only the four email server fields in Supabase (Host, Port, Username, Password). The code email, its words, its sender (`no-reply@send.wemovetomorrow.com`) and every other setting stay the same. Nothing in the app changes.

**Latest safe day: Monday 28 December, by noon**, with staging done first. Sign-ups open at about 07:30 on the 29th. Start on **Saturday 26 December**, because two steps wait on others.

| Part | Your hands | Waiting |
| --- | --- | --- |
| A. Brevo account | 10 min | **Brevo checks new accounts before they can send.** Allow up to a day or two. Start here |
| B. Domain records | 10 min | Usually minutes, sometimes a few hours |
| C. SMTP key | 3 min | None |
| D. Staging | 5 min | None |
| E. Production | 5 min | None |

Do it on a laptop if you can: you'll copy values between three tabs (Brevo, the DNS page, Supabase). A phone works too.

## No secrets anywhere

- The **SMTP key** goes from Brevo straight into Supabase's Password field. Don't put it in a chat, a note, an email, GitHub or the board (#830).
- If you lose it, make a new one (C) and delete the old one in Brevo.

## A. The Brevo account (Saturday)

1. Go to **brevo.com** → **Sign up free**. Use the email you use for WMT's other services.
2. Confirm your email from the message Brevo sends, and your phone number by the SMS code.
3. Answer the questions about the company. Say it sends **sign-in codes for an app** (transactional email), not marketing.
4. **You should see:** the Brevo dashboard, on the **Free** plan. If a banner says the account is under review, that's the wait. Carry on with B and C; the review can finish meanwhile.

## B. Prove we own the sending address (Saturday)

5. In Brevo: the account menu (top right) → **Settings** → **Senders, Domains, IPs** → **Domains** → **Add a domain**.
6. Type **`send.wemovetomorrow.com`**, exactly that, not `wemovetomorrow.com`.
7. When Brevo asks how to add the records, choose **Manually** (or "Authenticate the domain yourself"). Don't let Brevo sign in to Netlify or Cloudflare for you, and don't let it replace an existing DMARC record.
8. **You should see:** two or three records to add. A **Brevo code** (TXT), a **DKIM** record (one TXT, or two CNAMEs), and maybe a **DMARC** record (TXT). Keep this tab open.
9. In a new tab, open the domain's DNS **wherever it is that day**. On 24 December it was at **Netlify**; if the nameservers have moved to Cloudflare by then (`main-address.md`, part C), it's there instead. Only one of them is live, and records added to the other do nothing.
    - **Not sure which?** In Netlify: **Domains** → `wemovetomorrow.com`. If it says Netlify DNS is serving the domain, use Netlify. If Cloudflare shows `wemovetomorrow.com` as **Active**, use Cloudflare.
    - **Netlify:** **app.netlify.com** → **Domains** (in the team's menu) → `wemovetomorrow.com` → under **DNS records**, **Add new record**.
    - **Cloudflare:** **dash.cloudflare.com** → `wemovetomorrow.com` → **DNS** → **Records** → **Add record**.
10. For each record Brevo shows, copy Brevo's **Type**, **Name** and **Value** into the new record (Netlify calls them **Record type**, **Name** and **Value**; Cloudflare **Type**, **Name** and **Content**). Then **Save**.
    - **The Name:** both pages add `.wemovetomorrow.com` themselves. If Brevo shows a name ending in `wemovetomorrow.com`, type only the part before it (for example `brevo1._domainkey.send`), so the domain isn't there twice.
    - **On Cloudflare, switch a CNAME's Proxy status to DNS only** (grey cloud). Orange breaks it. Netlify has no such switch.
    - **DMARC: only if there's no `_dmarc.send` record yet.** The main domain's own `_dmarc` stays as it is. If Brevo won't authenticate without its DMARC, add it then.
    - **Only add. Don't delete or change anything already there, above all on `send` and Resend's records.** They're how we go back.
11. Back in Brevo: **Authenticate this domain** (or **Verify**).
12. **You should see:** `send.wemovetomorrow.com` marked **Authenticated**. If it says a record isn't found yet, wait 15 minutes and press it again.
13. Check **Settings** → **Senders, Domains, IPs** → **Senders**. If `no-reply@send.wemovetomorrow.com` isn't listed, **Add a sender** with name **WMT** and that address.

## C. The SMTP key (any time after A)

14. In Brevo: the account menu → **Settings** → **SMTP & API** → the **SMTP** tab.
15. **Write down two things that aren't secret:** the **SMTP server** (`smtp-relay.brevo.com`) and the **Login**. The Login looks like an email address, often `…@smtp-brevo.com`. The Login is *not* the server name.
16. **Generate a new SMTP key** → enter the code Brevo sends you → name it **`supabase-staging`** → if Brevo asks for a type, choose **Standard** → **Generate**.
17. **You should see:** the key, once only. Leave it on screen and go straight to D.

## D. Staging first (Sunday 27 December)

18. In a new tab: **supabase.com/dashboard** → the **staging** project (`ymyijyrbcnudogecvacd`).
19. **Authentication** → **Emails** → the **SMTP Settings** tab. **Enable Custom SMTP** is already on. Leave it on.
20. **Before changing anything, note what Host, Port and Username say now** (Resend's). That's how you go back.
21. Change only these four:
    - **Host:** `smtp-relay.brevo.com`
    - **Port number:** `587`
    - **Username:** the Login from step 15
    - **Password:** paste the key from step 17
22. **Leave everything else as it is:** Sender email, Sender name, Minimum interval between emails, and everything else on the page. Then **Save changes**.
23. **You should see:** "Successfully updated" or similar, with no error. An error about the login means the Username holds the server name or the key is wrong: check step 15, or make a new key.
24. **Test:** open the staging app, **`staging-test.wmt-v2.pages.dev`**, in a private window. Type a Gmail you own and press **Send me a code**. Then do it once more with an Outlook or Yahoo address, if you have one. (Not `app.wemovetomorrow.com`: that's production.)
25. **You should see:** the 8-digit code within a minute, in the inbox, not spam, from `no-reply@send.wemovetomorrow.com`. It will likely have a small **"Sent with Brevo"** mark at the bottom (see below). In Brevo, **Transactional** → **Logs** shows it as delivered.
26. On the board (#830), say **"Staging is on Brevo"**. Don't paste any value. The Reviewer then runs **Actions → Auth email settings → staging**, which checks that nothing else on that page moved.
    - **If the code doesn't come within 5 minutes:** look in spam, then in Brevo → **Transactional** → **Logs**. If Brevo shows nothing, the account review (A) may not be finished: go back to Resend (steps 32 to 34) on staging, and say so on the board.

## E. Production (Monday 28 December, by noon)

**First, the spare Resend key** (so going back on the night takes two minutes, not a hunt): **resend.com** → **API Keys** → **Create API key** → name it **`supabase-going-back`** → **Sending access** → **Add**. Save it in your own password manager and nowhere else. Then:

27. In Brevo: **Generate a new SMTP key** again, named **`supabase-production`**. Use a separate key, so either one can be cut off alone.
28. Supabase → the **production** project (`hnrqxljywcecfucvtyrh`) → **Authentication** → **Emails** → **SMTP Settings**.
29. Note Host, Port and Username as in step 20, then make the same four changes as in step 21, with the production key. **Save changes**.
30. **Test:** on **`app.wemovetomorrow.com`**, sign out on one device, then sign in with an email code to your own address.
31. **You should see:** the code arrives as in step 25. Say **"Production is on Brevo"** on the board (#830), and the Reviewer runs **Actions → Auth email settings → production** as the check. If the code doesn't come, go back to Resend now (steps 32 to 34): there's still time before the 29th.

## Going back to Resend (any time, 2 minutes)

32. Supabase → the project → **Authentication** → **Emails** → **SMTP Settings**. Put back the Host, Port and Username you noted in step 20 (Resend's).
33. For the Password, paste the spare Resend key from your password manager (made on the 28th, at the start of E). On staging, a new Resend key made the same way will do. If it's missing: **resend.com** → **API Keys** → **Create API key** → **Sending access**. Then **Save changes**, and test as in step 24.
34. Leave the Brevo records in the DNS. They do no harm, and make it quick to switch again.

## Good to know

- **The "Sent with Brevo" mark.** Brevo's help page says emails sent from the free plan *always* include it, and makes no exception for SMTP. So expect a small Brevo mark at the bottom of the code email. Only a paid plan removes it. Check how it looks in step 25.
- **Past 300 in a day, codes come late, not refused.** Brevo holds extra transactional emails in a queue for the next day. So the app wouldn't say "use Google": the person waits, and the code may have expired by the time it comes. The admin home and the watchdog warn from 70 people a day today, and from 210 once draft #820 goes in with this change.
- **Brevo's day and Resend's day may start at different hours.** Plan as if the whole of 29 December is one allowance.
- **Supabase's own limit** on sign-in emails is 100 an hour (`supabase/auth.json`). Draft #820 raises it to 250 for the 29th, and the Reviewer applies it after your yes.
