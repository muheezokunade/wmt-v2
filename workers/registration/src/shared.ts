// What the season sign-up (index.ts) and the event sign-up (events.ts, GSN-2027) share.
export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_KEY: string;
  ALLOWED_ORIGINS: string;
  ALLOW_PREVIEW_ORIGINS?: string;
  REGISTRATION_LIMIT: { limit(input: { key: string }): Promise<{ success: boolean }> };
}

const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.wmt-v2\.pages\.dev$/;

export function allowedOrigin(request: Request, env: Env) {
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  const configured = env.ALLOWED_ORIGINS.split(',').map((value) => value.trim());
  return configured.includes(origin) || (env.ALLOW_PREVIEW_ORIGINS === 'true' && PREVIEW_ORIGIN.test(origin))
    ? origin : null;
}
