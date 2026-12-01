/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** https://<project-ref>.supabase.co. Set at build time by the deploy workflow. */
  readonly VITE_SUPABASE_URL?: string;
  /** The project's public (anon or publishable) key. Safe in the browser: RLS protects the data. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** The files Worker (F-07), e.g. https://wmt-files-staging.<account>.workers.dev. Set by the deploy workflow. */
  readonly VITE_FILES_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
