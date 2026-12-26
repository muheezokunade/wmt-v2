# Turnstile on Join and event sign-ups: Muheez's two Cloudflare steps

**Why:** the Join page and event sign-ups have no robot check, only a limit of 30 a minute per address (`join-map.md`). From Friday they get the same invisible Turnstile check as sign-in. It stays **switched off** until both steps below are done. Most people never see it; a suspicious browser gets a small tick box.

**About 5 minutes, no waiting.** A laptop is easiest; a phone works. Do it any time: the check only switches on with Friday's release, after the Reviewer's word.

## No secrets written down

- The **Secret key** goes from Cloudflare's Turnstile page straight into the Worker's **Secret** field. Don't put it in a chat, a note, GitHub or #27.
- The **Site key** is public, and nothing in these steps touches it.

## 1. Let the widget work on our website

1. **dash.cloudflare.com** → **Turnstile** (left menu, under the account, not under a domain) → the widget **WMT sign-in**.
2. **Settings** → **Hostname Management** → **Add Hostnames**.
3. Type **`wemovetomorrow.com`** → **Add**. Cloudflare counts every subdomain under it, so this one entry also covers `www.wemovetomorrow.com`.
4. **Save** (if the page asks).
5. **You should see:** `wemovetomorrow.com` in the list, next to `wmt-v2.pages.dev` and `app.wemovetomorrow.com`. Change nothing else on the page: not the mode, not the keys.

## 2. Give the sign-up Worker the secret key (staging first, then production)

6. Still on the widget's page, find the **Secret key** and press **Copy**. Don't rotate it: Supabase's sign-in check uses the same key.
7. In the left menu: **Workers & Pages** → **`wmt-registration-staging`** → **Settings** → **Variables and Secrets** → **Add variable**.
8. **Key:** `TURNSTILE_SECRET`, exactly. **Value:** paste. Tick the **Secret** box. Then **Add 1 variable and deploy**. (Cloudflare's page on 26 Dec, as Claude 1 found it: the button is **Add variable**, the boxes are **Key** and **Value**, **Secret** is a tick box.)
9. **You should see:** `TURNSTILE_SECRET` listed with its value hidden, next to `SUPABASE_SERVICE_KEY`. Leave everything else on that page as it is.
10. Do steps 7 to 9 again for **`wmt-registration-production`**.
11. On #27, say **"Turnstile steps done"**. Don't paste any value.

## Good to know

- **Nothing changes for members** until Friday's release turns the check on. A secret the code doesn't use yet does no harm.
- **The Go live deploys keep it.** They upload only the database key, and Cloudflare keeps secrets that a deploy doesn't mention.
- **To take it back:** the same page, the **X** next to `TURNSTILE_SECRET`, then **Deploy**. Join then works as today, with the limit of 30 a minute.
