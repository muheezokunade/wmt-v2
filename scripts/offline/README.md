# Trying the offline screens on your own machine

For OFFLINE-2, 3 and 5 until they are connected. A made-up Supabase (`server.mjs`) and sample data; nothing leaves the computer.

**`connect.patch` is the real connection,** ready for after the release of 22 December: opening (`App.tsx`, `supabase.ts`), the
line (`AppShell.tsx`), every way to sign out, Today's sentence the next morning, and `e2e/journal-owner.spec.ts` for the
switch. Written on this branch with `tonight-2` (`a8f5cec8`) and Claude 6's half, `offline-store` (`c69c1f18`), merged in.

1. Merge `main`, then `offline-store`, then `git apply --3way scripts/offline/connect.patch`. If `offline-store` doesn't have
   the release yet, six files clash, only because #766 is in both: `git merge-file` with `7a8cbe8f` as the base settles all but
   one block in `Today.tsx`: keep `offline-store`'s `sayRefused`, with "that group is paused" for "that Space is paused".
2. `VITE_OFFLINE=true VITE_LOOKS=true VITE_SUPABASE_URL=https://trial.invalid VITE_SUPABASE_ANON_KEY=trial npx vite build --outDir /tmp/on && npx vite preview --outDir /tmp/on --port 4181`
3. `node scripts/offline/trial.mjs` runs the checks, about a minute. For the app with the switch off, build without
   `VITE_OFFLINE` and run `OFF=1 node scripts/offline/trial.mjs`.

The pictures put work in the stand-in store. On this branch without `main`: `git apply scripts/offline/trial.patch`, build with
`VITE_STAND_IN=true` as well, then `OUT=/tmp/pictures node scripts/offline/pictures.mjs`.

**The app's own browser tests on a build with the switch on:** set `OFFLINE_ON=1` for `journal-owner` and `tick-storage`.

**Size, as CI measures it** (22 December, limit 230 KB for Today): `tonight-2` 226.6, switched off 228.3, switched on 233.1.
