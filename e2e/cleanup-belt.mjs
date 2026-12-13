// G-04: deletes the belt test member this run made (e2e/setup-belt.mjs), by its id, and nothing else.
// STAGING ONLY. Their rows (membership, ledgers, belts, certificate, journal) go with the account.
import { existsSync, readFileSync } from 'node:fs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, PROJECT_REF: ref } = process.env;
if (!url || !service || !ref || ref === PRODUCTION_REF || url.includes(PRODUCTION_REF)) process.exit(0);
if (!existsSync('e2e/.auth/belt.json')) process.exit(0);
const { email, userId } = JSON.parse(readFileSync('e2e/.auth/belt.json', 'utf8'));
if (!/^qa-belt\+[a-z0-9]+-[a-z0-9]+@example\.test$/i.test(email ?? '') || !userId) throw new Error('Not this run\'s belt test member');
const auth = service.startsWith('sb_') ? { apikey: service } : { apikey: service, Authorization: `Bearer ${service}` };
const res = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE', headers: auth });
console.log(`Belt test member ${res.ok ? 'removed' : `not removed (HTTP ${res.status})`} (${email}).`);
