# The 20-inbox sign-in code test (F-12)

**Done when:** 20 codes sent to 20 outside addresses within 10 minutes all arrive.

Muheez runs this from his own computer, on **staging**. It takes about 20 minutes, including the follow-up with the owners. It sends real emails through the same Resend sender as production (`no-reply@send.wemovetomorrow.com`), so a pass on staging is a pass for the beta's sign-in emails.

## 1. Before: 20 addresses whose owners agreed

- Ask 20 people (family members, friends, beta members) whether they're happy to get one WMT test code. Tell them it's a test and they don't need to do anything with it.
- Mix the providers, as members do: about 8 Gmail, 4 Outlook or Hotmail, 2 Yahoo, 2 iCloud, and 4 work or school addresses. A spread shows a provider that filters us.
- Put them in a file **outside the repo**, for example `~/wmt-f12/addresses.txt`, one per line. Lines starting with `#` are skipped.
- Never commit, upload or paste the list. The script shows each address masked (`a•••@gmail.com`).

Check the list (this sends nothing):

```bash
node scripts/send-test-codes.mjs ~/wmt-f12/addresses.txt --dry-run
```

## 2. Send

You need staging's **URL** and **public (anon) key** from Supabase → staging project → Project Settings → API. Paste them in your own terminal only.

```bash
SUPABASE_URL=https://ymyijyrbcnudogecvacd.supabase.co SUPABASE_ANON_KEY=… node scripts/send-test-codes.mjs ~/wmt-f12/addresses.txt
```

- Codes go out 25 seconds apart, so 20 take about 8 minutes, inside the 10-minute window and the 100-an-hour limit.
- Every line should say `sent`. A `failed: HTTP 429` means the send limit was hit: wait an hour and run it again.
- The script refuses production.

## 3. Check every inbox

The script writes `inbox-results.csv` next to your list, with one row per address (masked). Ask each owner, within 10 minutes of their line's time:

| Column | What to ask |
| --- | --- |
| arrived | Did an email from WMT arrive? |
| minutes to arrive | How long after the time on the line? |
| inbox or spam | Inbox, Promotions, Spam or Junk? |
| logo and 8-digit code | Does it show the WMT logo, "As salaamu alaykum" and an 8-digit code, with no "Sign in" link? |

**Pass:** all 20 arrived within 10 minutes, each with the logo and an 8-digit code. Spam doesn't count as a pass. Note the provider, so the sender's DNS records (SPF, DKIM, DMARC on `send.wemovetomorrow.com`) can be fixed in Resend.

## 4. After: remove the test accounts

Asking for a code made a staging account for each address. Remove the ones nobody signed in to. This needs staging's **service** key, pasted for this one run:

```bash
SUPABASE_URL=https://ymyijyrbcnudogecvacd.supabase.co SUPABASE_SERVICE_KEY=… node scripts/send-test-codes.mjs ~/wmt-f12/addresses.txt --cleanup
```

Then delete `addresses.txt`. On #27, post only the counts (for example "20 of 20 within 10 minutes, all in the inbox, logo and code shown") and the providers of any that failed. Never post an address.
