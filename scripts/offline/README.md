# Trying the offline screens on your own machine

For OFFLINE-2, 3 and 5 until they are connected. A made-up Supabase (`server.mjs`) and sample data; nothing leaves the computer.

1. `git apply scripts/offline/trial.patch` connects the parts to the app, with the stand-in store. Never commit that.
2. `VITE_OFFLINE=true VITE_LOOKS=true VITE_SUPABASE_URL=https://trial.invalid VITE_SUPABASE_ANON_KEY=trial npx vite build --outDir /tmp/on && npx vite preview --outDir /tmp/on --port 4181`
3. `node scripts/offline/trial.mjs` runs the checks; `OUT=/tmp/pictures node scripts/offline/pictures.mjs` takes the pictures.
   For the app with the switch off, build without `VITE_OFFLINE` and run `OFF=1 node scripts/offline/trial.mjs`.
