// No listing or stale sweep: only delete manifest accounts with this run’s exact email and ID.
import { readFileSync } from 'node:fs';
import { selectSignupFixtures } from './helpers/signup-fixtures.mjs';

const stagingRef = 'ymyijyrbcnudogecvacd';
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, PROJECT_REF: ref, SIGNUP_TAG: tag } = process.env;
if (!service || ref !== stagingRef || url !== `https://${stagingRef}.supabase.co`) {
  throw new Error('Refusing signup cleanup outside WMT staging');
}
const manifest = JSON.parse(readFileSync('e2e/.auth/signup.json', 'utf8'));
const targets = selectSignupFixtures(tag, manifest);
const headers = service.startsWith('sb_') ? { apikey: service } : { apikey: service, Authorization: `Bearer ${service}` };
const present = [];
for (const { path, email, userId } of targets) {
  const response = await fetch(url + path, { headers });
  if (response.status === 404) continue;
  if (!response.ok) throw new Error('Could not verify a signup fixture; cleanup stopped');
  const user = await response.json();
  if (user.id !== userId || user.email !== email) throw new Error('Signup ownership mismatch; cleanup stopped');
  present.push(path);
}
for (const path of present) {
  const response = await fetch(url + path, { method: 'DELETE', headers });
  if (!response.ok && response.status !== 404) throw new Error('Could not remove this run’s signup fixture');
}
console.log(`Removed ${present.length} account(s) for this signup run.`);
