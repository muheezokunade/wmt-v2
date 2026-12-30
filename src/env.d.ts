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
  /** MEMORISE-PLACES: where a memorised portion is, and what's memorised by surah and juz; off unless "true". */
  readonly VITE_MEMORISE_PLACES?: string;
  /** G-18: 3D medals on You, off unless "true". */
  readonly VITE_MEDALS?: string;
  /** GOAL-SIM: the goal simulator. Off unless 'true'. */
  readonly VITE_GOAL_SIMULATOR?: string;
  /** GOAL-SIM 2: own pace, working back and Your Future Self. Off unless 'true', and it needs VITE_GOAL_SIMULATOR too. */
  readonly VITE_GOAL_SIMULATOR_2?: string;
  /** The plan to finish the Qur'an (#931). Off unless 'true'. */
  readonly VITE_QURAN_PLAN?: string;
  /** GOAL-SIM 3: history, the month review's comparison, the coach's sums and the share card. Needs the other two; off. */
  readonly VITE_GOAL_SIMULATOR_3?: string;
  /** GOAL-SIM 3: the coach may be told what the simulator worked out. Needs the three above and VITE_COACH_PAST; off. */
  readonly VITE_COACH_SUMS?: string;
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
