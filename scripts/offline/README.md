# Trying the offline screens on your own machine

For OFFLINE-2, 3 and 5 until they are connected. A made-up Supabase (`server.mjs`) and sample data; nothing leaves the computer.

**`connect.patch` is the real connection,** ready for after the release of 22 December: opening (`App.tsx`, `supabase.ts`), the
line (`AppShell.tsx`), every way to sign out, and Today's sentence the next morning. Written on this branch with `main` at
`3ffbeb5` merged in. Not in it: `ticks.ts` and Close your day.

1. Merge `main`, then `git apply --3way scripts/offline/connect.patch`.
2. `VITE_OFFLINE=true VITE_LOOKS=true VITE_SUPABASE_URL=https://trial.invalid VITE_SUPABASE_ANON_KEY=trial npx vite build --outDir /tmp/on && npx vite preview --outDir /tmp/on --port 4181`
3. `node scripts/offline/trial.mjs` runs the checks, about a minute. For the app with the switch off, build without
   `VITE_OFFLINE` and run `OFF=1 node scripts/offline/trial.mjs`.

The pictures put work in the stand-in store. On this branch without `main`: `git apply scripts/offline/trial.patch`, build with
`VITE_STAND_IN=true` as well, then `OUT=/tmp/pictures node scripts/offline/pictures.mjs`.

**`e2e/journal-owner.spec.ts` with the switch on:** its first two tests stop at the sign-out warning, as OFFLINE-5 asks (signing
out no longer keeps a draft or an entry on the phone). The third sees the entry sent twice, with one id, until the journal
queue is connected to the store. All of it passes with the switch off, which is how the checks build it.
