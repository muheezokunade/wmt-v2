import { randomBytes } from 'node:crypto';

// #27 (Reviewer, 23 Dec): a sign-in code lasts 10 minutes (otp_expiry 600), and with more tests in a shard the time
// between the job's setup and a test that uses its code grew past that. So a test asks for its code when it starts,
// from the same Auth admin API e2e/setup-signup.mjs uses (no email is sent). Codes aren't made to last longer.
// Needs SUPABASE_URL and SUPABASE_SERVICE_KEY (CI's local Supabase); without them, the code the setup saved is used.
// Refuses production. Prints no code or key.
const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';

export async function freshCode(email: string, kind: 'signup' | 'magiclink', saved?: string): Promise<string> {
  const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service } = process.env;
  if (!url || !service) {
    if (!saved) throw new Error('No sign-in code: SUPABASE_URL and SUPABASE_SERVICE_KEY are needed');
    return saved;
  }
  if (url.includes(PRODUCTION_REF)) throw new Error('Refusing to run against production');
  const auth: Record<string, string> = service.startsWith('sb_') ? { apikey: service } : { apikey: service, Authorization: `Bearer ${service}` };
  // A new, unconfirmed address gets a new sign-up code by asking again; a confirmed one gets a sign-in code.
  const body = kind === 'signup' ? { type: 'signup', email, password: randomBytes(24).toString('base64url') } : { type: 'magiclink', email };
  for (let attempt = 0; ; attempt += 1) {
    const answer = await fetch(`${url}/auth/v1/admin/generate_link`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (answer.ok) {
      const link = (await answer.json()) as { properties?: { email_otp?: string }; email_otp?: string };
      const code = link.properties?.email_otp ?? link.email_otp;
      if (code && /^(\d{8}|\d{6})$/.test(code)) return code;
      throw new Error('The fresh sign-in code is not 6 or 8 digits');
    }
    // A busy answer is asked again, twice, as staging-api.mjs does; any other answer stops the test.
    if (attempt >= 2 || ![408, 425, 429, 500, 502, 503, 504].includes(answer.status)) throw new Error(`No fresh sign-in code (HTTP ${answer.status})`);
    await new Promise((resolve) => setTimeout(resolve, 5_000 * (attempt + 1)));
  }
}
