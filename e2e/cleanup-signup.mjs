// Removes the fresh sign-up member and their invite after the run (see e2e/setup-signup.mjs). STAGING ONLY.
import { existsSync, readFileSync } from 'node:fs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, PROJECT_REF: ref } = process.env;
if (!url || !service || !ref || ref === PRODUCTION_REF || url.includes(PRODUCTION_REF)) process.exit(0);
if (!existsSync('e2e/.auth/signup.json')) process.exit(0);
const { email, invite, userId } = JSON.parse(readFileSync('e2e/.auth/signup.json', 'utf8'));
if (!/^qa-signup\+[a-z0-9]+-[a-z0-9]+@example\.test$/i.test(email)) throw new Error('Not a sign-up test address');

const auth = service.startsWith('sb_') ? { apikey: service } : { apikey: service, Authorization: `Bearer ${service}` };
const call = (path, method) => fetch(`${url}${path}`, { method, headers: { ...auth, 'Content-Type': 'application/json' } });

await call(`/rest/v1/invites?code=eq.${encodeURIComponent(invite)}`, 'DELETE');
if (userId) await call(`/auth/v1/admin/users/${encodeURIComponent(userId)}`, 'DELETE');
console.log(`Removed the sign-up test member (${email}) and their invite.`);
