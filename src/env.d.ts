/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** https://<project-ref>.supabase.co. Set at build time by the deploy workflow. */
  readonly VITE_SUPABASE_URL?: string;
  /** The project's public (anon or publishable) key. Safe in the browser: RLS protects the data. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** The files Worker (F-07), e.g. https://wmt-files-staging.<account>.workers.dev. Set by the deploy workflow. */
  readonly VITE_FILES_URL?: string;
  /** Sentry DSN for the app (F-08); a repository variable, set at build time. */
  readonly VITE_SENTRY_DSN?: string;
  /** "staging" for pull request previews, "production" for main. */
  readonly VITE_SENTRY_ENVIRONMENT?: string;
  /** The git commit the build came from. */
  readonly VITE_RELEASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
