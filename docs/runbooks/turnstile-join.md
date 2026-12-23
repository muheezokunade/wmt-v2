# Turnstile on Join and event sign-ups (TURNSTILE-JOIN)

**Built switched off.** The Join page and event sign-ups get the same invisible Cloudflare check as sign-in. Most people see nothing; a suspicious browser gets a small tick box above the button. Until it's on, they work exactly as today, behind the limit of 30 sign-ups a minute per address (`join-map.md`).

## What it needs

- **Muheez's two Cloudflare steps** (`turnstile-join-steps.md`): `wemovetomorrow.com` on the widget, and the `TURNSTILE_SECRET` secret on `wmt-registration-staging` and `-production`.
- **The switch:** the GitHub environment variable **`JOIN_TURNSTILE`** = `on`, in the **staging** environment first, then **production**. One variable drives both halves:
  - **The app** (`deploy.yml` → `VITE_JOIN_TURNSTILE`) asks Cloudflare for a token on the tap and sends it with the sign-up. It needs the site key too (`VITE_TURNSTILE_SITE_KEY`, already set for sign-in).
  - **The Worker** (`go-live.yml` `registration`, and `registration-worker.yml` for staging, pass `TURNSTILE_JOIN`) checks the token with Cloudflare's `siteverify`. It checks the site (our own hostnames, and previews only on staging) and the form (`join` or `event`). It refuses with `403 robot_check` if any of that fails, and runs only when `TURNSTILE_SECRET` is set too.

## Switching on (the app first, then the Worker)

The app must send tokens before the Worker asks for them, or every sign-up is refused.
1. Set `JOIN_TURNSTILE` = `on` in the environment.
2. **The app:** the next release (or a manual **Deploy to Cloudflare Pages** run) carries it. The build's step "Which build this is" doesn't print it; check in the page that a sign-up's request carries `turnstile`.
3. **The Worker:** Go live → `registration` (production), or the Registration Worker workflow on staging.
4. **Check:** a sign-up on a phone saves as before. Then a request without a token is refused with `robot_check` (staging: a `curl` like the one in `turnstile.md`, to `/v1/register`).

## The secret survives every deploy

Go live's `registration` step uploads only `SUPABASE_SERVICE_KEY` with `--secrets-file`. At the wrangler version we pin (4.170.0), that keeps every other secret:
- Wrangler's own help for `--secrets-file` says it "Applies additively with secrets from previous deployments - omitted secrets will not be deleted".
- The help for `--keep-vars` says: "Note that secrets are never deleted by deployments".
- In its code, the deploy upload is sent with `keepSecrets: true`, which keeps the existing `secret_text` bindings.

Only the variables are replaced on each deploy. That's why `TURNSTILE_JOIN` is passed with `--var` every time.

## Switching off (the Worker first, then the app)

1. Delete `JOIN_TURNSTILE`, or set it to anything but `on`.
2. Go live → `registration`: the Worker stops asking.
3. The next app release stops asking Cloudflare.

Quickest of all: remove `TURNSTILE_SECRET` from the Worker in Cloudflare (Settings → Variables and Secrets → X → Deploy). The check is off at once, whatever the variable says.

## What people see

- **Nothing, usually.** The token is fetched on the tap ("Save my place", "Register free"), which can add a second or two on a slow line.
- **If Cloudflare wants a click:** a small box above the button, then the sign-up carries on by itself.
- **If the browser can't be checked**, or the Worker refuses: "We couldn’t check this browser just now. Try again in a moment." Nothing is saved, and nothing they typed is lost.
- **If Cloudflare itself is down** (`siteverify` unreachable, a 5xx or `internal-error`): the sign-up goes ahead, as if the check were off. A robot can't cause Cloudflare's outage, and the per-address limit is still in front.
- **If our secret key is wrong or missing** (`invalid-input-secret`, `missing-input-secret`, for example a wrong paste in Muheez's step 2): the same, the sign-up goes ahead. Sentry also gets an error at once: "Join robot check: Cloudflare refused our secret key …", with no address or token. **Fix it the same day:** copy the widget's Secret key again into `TURNSTILE_SECRET` (`turnstile-join-steps.md`, step 2).

## How we know it's working

Each sign-up writes one log line with the result and the form only, never the address, token or person:
`{"robot_check":"pass","form":"join"}`. The result is one of:
- `off`: the switch is off, or there's no secret;
- `pass`: checked, and the browser passed;
- `fail`: refused with `robot_check`;
- `unchecked`: Cloudflare was down, or refused our key.

To read them: Cloudflare → **Workers & Pages** → `wmt-registration-production` → **Logs** → the live log (real-time logs), then sign up once on a phone. Or, from a terminal signed in to the account: `npx wrangler tail wmt-registration-production --format pretty --search robot_check`.
- **Once switched on,** nearly every line should say `pass`.
- **`off` after switching on:** the variable or the secret isn't there.
- **`unchecked`:** look in Sentry. A key problem shows there by name.
- **Many `fail` lines in a row:** robots being turned away. If real people say they can't join, look at the box on a phone.

## Tests

- **Worker:** `workers/registration/src/robot.test.ts` covers:
  - off: no call to Cloudflare;
  - a pass on our site and form, where the token never reaches the database;
  - missing, refused, other-site and other-form tokens: 403 with nothing written;
  - preview tokens on staging only;
  - Cloudflare down;
  - the limit checked first.
- **App:** `src/lib/joinRobot.test.ts` covers:
  - off: no widget and no token;
  - on: tokens made for `join` and for `event`;
  - a failed check and the Worker's refusal, both told plainly.
