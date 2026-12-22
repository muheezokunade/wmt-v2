# Trying the offline screens on your own machine

For OFFLINE-2, 3 and 5. A made-up Supabase (`server.mjs`) and sample data; nothing leaves the computer. The app is connected
to them (opening, the line, every way to sign out, Today's sentence the next morning), all behind `VITE_OFFLINE`.

1. `node scripts/offline/app.mjs` checks Today and Close your day on the phone's store (`CHROMIUM_PATH` for a browser of your own).
2. `VITE_OFFLINE=true VITE_LOOKS=true VITE_SUPABASE_URL=https://trial.invalid VITE_SUPABASE_ANON_KEY=trial npx vite build --outDir /tmp/on && npx vite preview --outDir /tmp/on --port 4181`
3. `node scripts/offline/trial.mjs` runs the checks, about a minute. For the app with the switch off, build without
   `VITE_OFFLINE` and run `OFF=1 node scripts/offline/trial.mjs`.

The pictures put work in the stand-in store. On this branch without `main`: `git apply scripts/offline/trial.patch`, build with
`VITE_STAND_IN=true` as well, then `OUT=/tmp/pictures node scripts/offline/pictures.mjs`.

**The app's own browser tests on a build with the switch on:** set `OFFLINE_ON=1` for `journal-owner` and `tick-storage`.

**Size, as CI measures it** (23 December, on `main` and Wednesday's set, limit 212 KB for Today): without this 210.7,
switched off 211.5, switched on 217.6.
