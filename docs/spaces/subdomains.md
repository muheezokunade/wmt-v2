# A Space's own address (MT-08)

Each Space can open at `<slug>.wemovetomorrow.com`, where the slug is `spaces.slug`. It is **off**. This page says what is built and what has to be set up before it can be switched on. Nothing here has been done to Cloudflare, DNS or Supabase.

## What is built

| Part | Where |
| --- | --- |
| Finding the Space from the address; names no Space may have | `workers/shared/spaceHost.ts` |
| On a Space's address the app opens that Space, or says "You're not in this Space". It never opens another Space there | `src/lib/spaces.ts` (`spaceForAddress`), `src/app/AppGate.tsx` |
| The database refuses a reserved name for a new Space or a changed slug | migration `mt08_reserved_slugs` |
| The files, payments, notify and Quran Workers accept Space addresses | only with `ALLOW_SPACE_ORIGINS = "true"` |

Reserved names are active as soon as the migration runs. The rest needs `VITE_SPACE_HOSTS=true` in the app build and `ALLOW_SPACE_ORIGINS=true` on each Worker. Neither is set anywhere. These are build settings, not a `platform_flags` row, because the address has to be known before the app talks to the database.

## Sign-in

- The browser keeps a sign-in for one address only. A member signed in at `app.` signs in again at `noor.`.
- Google and email links come back to the address the member started from. Supabase only allows addresses on its list, and sends anyone else to the main app.
- **Add each Space's address to that list by name** (`https://noor.wemovetomorrow.com/auth/callback`), not `https://*.wemovetomorrow.com/**`. With a wildcard, any forgotten or taken-over address under our domain could receive a sign-in.

## Before switching it on

1. **Serve the app at the addresses.** Cloudflare Pages can't take `*.wemovetomorrow.com` as a custom domain ([known issues](https://developers.cloudflare.com/pages/platform/known-issues/)), so choose one:
   - **Add each Space to the Pages project by hand.** Simple, and right for the first Spaces. A project can have 100 custom domains on the Free plan ([limits](https://developers.cloudflare.com/pages/platform/limits/)).
   - **A small Worker on `*.wemovetomorrow.com/*`** that passes requests to Pages. Needed only for many Spaces. It would also catch the website, email and other addresses unless each is left out, so test it on another domain first.
2. Add each address to Supabase's redirect list, staging first.
3. Set `ALLOW_SPACE_ORIGINS=true` on the Workers, then `VITE_SPACE_HOSTS=true` in the app build.
4. Check on staging: sign in by code and by Google at a Space's address, upload a photo, open the reader, and open the address of a Space you aren't in.
5. Check no existing Space has a reserved name: `select slug from spaces where slug = any (private.reserved_space_slugs())`.

**To undo it:** unset `VITE_SPACE_HOSTS` and rebuild. Every address then opens the last-used Space, as `app.` does.

## Not included

A Space's own colours or logo at its address, a domain the owner brings (`app.theirname.com`), and moving a Space to a new slug with a redirect from the old one.
