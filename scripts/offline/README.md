# Trying the offline screens on your own machine

For OFFLINE-2, 3 and 5 until they are connected. A made-up Supabase (`server.mjs`) and sample data; nothing leaves the computer.

1. `git apply scripts/offline/trial.patch` connects the parts to the app. Never commit that.
2. `VITE_OFFLINE=true VITE_LOOKS=true VITE_SUPABASE_URL=https://trial.invalid VITE_SUPABASE_ANON_KEY=trial npx vite build --outDir /tmp/on && npx vite preview --outDir /tmp/on --port 4181`
3. `node scripts/offline/trial.mjs` runs the checks, on the real store. The pictures put work in the stand-in store: build again
   with `VITE_STAND_IN=true` as well, then `OUT=/tmp/pictures node scripts/offline/pictures.mjs`.
   For the app with the switch off, build without `VITE_OFFLINE` and run `OFF=1 node scripts/offline/trial.mjs`.
