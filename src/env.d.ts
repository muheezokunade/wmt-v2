/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** https://<project-ref>.supabase.co. Set at build time by the deploy workflow. */
  readonly VITE_SUPABASE_URL?: string;
  /** The project's public (anon or publishable) key. Safe in the browser: RLS protects the data. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
