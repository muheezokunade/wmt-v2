# What the app stores for offline, and who needs it (study, 26 Dec 2026)

Reviewer, #830 26 Dec 01:56. A study only: nothing is changed. Measured on `main` at `043c911e`.

## How it was counted

- **Two builds:** one as production builds it (`VITE_WMT_BUILD=production`, Looks on, motion and medals off) and one as staging and previews build it.
- **The service worker stores** every file that `vite.config.ts`'s `globPatterns` matches, minus `globIgnores`. That list is read from the built `sw.js`.
- **Each `/assets/` file goes in one group:** which routes in `src/app/routes.tsx` reach it through their imports. Imports include what a page loads later, such as its sheets. A file that the first load needs is "shell". A file that any member page reaches counts as the member's.
- **Sizes:** raw, and gzip at level 6. The network's brotli is somewhat smaller.

## Counts

| Group | Production: files | raw | gzip | Staging: files | gzip |
|---|---:|---:|---:|---:|---:|
| **Shell** (first load, any page: React, the router, Supabase, the app, the font) | 68 | 781 KB | 267 KB | 78 | 278 KB |
| **Member pages** (Today, Goals, Community, Grow, You and what they open) | 178 | 1,048 KB | 489 KB | 204 | 506 KB |
| Sign-in and joining (`/signin`, `/invite`, `/spaces/new`) | 19 | 63 KB | 27 KB | 16 | 21 KB |
| Public website (home, join, events, privacy, terms, store, verify) | 23 | 97 KB | 40 KB | 23 | 40 KB |
| Admin (`/admin/*`) | 33 | 210 KB | 78 KB | 35 | 79 KB |
| Dev pages (`/dev/*`) | 0 | — | — | 45 | 76 KB |
| **All of `/assets/`** | **321** | 2,199 KB | **900 KB** | **401** | **1,000 KB** |
| Outside `/assets/` (icons, `index.html`, manifest) | 13 | 77 KB | 59 KB | 13 | 59 KB |

**Claude 5's 401 is the staging count.** A production phone stores 321: the dev pages aren't in the production build (DEV-PROD).

## What a member needs with no connection

Shell plus member pages: **246 files, about 756 KB gzip**, plus the 59 KB outside `/assets/`, so about 815 KB in all.

- **Today a new phone downloads 959 KB** (900 + 59).
- **With only those two groups** it would download about 815 KB, which is **75 files and about 145 KB less** (sign-in 27 KB, website 40 KB, admin 78 KB).
- **Those 145 KB would still load when opened online,** as now. Admins open admin online anyway, and sign-in needs a connection in any case.

## Worth knowing before any change

- **Some admin and website CSS loads with the shell.** `Admin-*.css` (3 KB gzip) and `Website-*.css` (3 KB) are reached from the first load, so they'd stay even if admin and website files were left out.
- **The member group holds the certificate fonts.** Great Vibes and three Cormorant Garamond faces come to 107 KB, and `quranFont-*.css` (the Amiri font inline) to 44 KB gzip. Certificates and the reader are member pages, so they stay in the member group. They're the largest files in it if the member group is ever trimmed.
- **The Opus encoder is already left out** (`globIgnores`, about 174 KB gzip). It loads only when someone records.
- **Leaving files out of the precache** would mean the service worker's list follows route groups, not file types. The way to do that (for example `globIgnores` by chunk name, or `manifestTransform`) is for after you've read this.
