/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** TH-01 device looks are off unless explicitly enabled for this build. */
  readonly VITE_LOOKS?: string;
  /** UI-MOTION: "true" turns the small animations on (previews; production only with MOTION_ON). */
  readonly VITE_MOTION?: string;
  /** B-17: "true" shows Google's own sign-in button (production only with GOOGLE_BUTTON_ON, or the test preview). */
  readonly VITE_GOOGLE_BUTTON?: string;
  /** B-17: the Google web client ID (public), the same one Supabase's Google provider uses. */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** G-18: 3D medals on You, off unless "true". */
  readonly VITE_MEDALS?: string;
  /** FOCUS-NIGHT: tonight's recitation and Friday's Al-Kahf on the Qur'an home. On in previews and production, unless FOCUS_NIGHT_OFF is true. */
  readonly VITE_FOCUS_NIGHT?: string;
  /** https://<project-ref>.supabase.co. Set at build time by the deploy workflow. */
  /** 'production' on main deploys; anything else (PR previews, staging-test, local) shows the Staging badge. */
  readonly VITE_WMT_BUILD?: string;
  readonly VITE_SUPABASE_URL?: string;
  /** The project's public (anon or publishable) key. Safe in the browser: RLS protects the data. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** F-11: the Cloudflare Turnstile site key (public), a GitHub variable per environment. Unset: no captcha. */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  /** TURNSTILE-JOIN: "on" asks for a Turnstile token on Join and event sign-ups (from the GitHub variable JOIN_TURNSTILE). */
  readonly VITE_JOIN_TURNSTILE?: string;
  /** The files Worker (F-07), e.g. https://wmt-files-staging.<account>.workers.dev. Set by the deploy workflow. */
  readonly VITE_FILES_URL?: string;
  /** COACH: the coach Worker, e.g. https://wmt-coach-staging.<account>.workers.dev. Unset, the coach is closed. */
  readonly VITE_COACH_URL?: string;
  readonly VITE_COACH_REPORT?: string;
  /** ADHKAAR: "true" shows Grow › Adhkaar. On in production for the owner alone, unless the repository variable ADHKAAR_OFF is true. */
  readonly VITE_ADHKAAR?: string;
  /** ADHKAAR-OWNER: "true" shows it to WMT's owner alone, with every text, checked or not. */
  readonly VITE_ADHKAAR_OWNER_ONLY?: string;
  /** GOAL-STEPS: "true" sets a goal in three steps (Goal, Actions, Plan). On in previews and production, unless the repository variable GOAL_STEPS_OFF is true. */
  readonly VITE_GOAL_STEPS?: string;
  /** Sentry DSN for the app (F-08); a repository variable, set at build time. */
  readonly VITE_SENTRY_DSN?: string;
  /** "staging" for pull request previews, "production" for main. */
  readonly VITE_SENTRY_ENVIRONMENT?: string;
  /**
   * Paystack public key (PAY-02): a variable in each GitHub environment. Test keys (pk_test_) on
   * staging and, until go-live (B-15), on production too. Public by design: it only opens Popup.
   */
  readonly VITE_PAYSTACK_PUBLIC_KEY?: string;
  /** The VAPID public key for web push (D-08); a variable in each GitHub environment. */
  readonly VITE_VAPID_PUBLIC_KEY?: string;
  /** D-08: the notify Worker, for "Send a test" in Settings (deploy.yml stages it like the other Workers). */
  readonly VITE_NOTIFY_URL?: string;
  /** The git commit the build came from. */
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
