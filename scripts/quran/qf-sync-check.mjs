// QURAN-OFFLINE: asks Quran Foundation's pre-live Content Sync once with our staging client, and prints only the status
// codes and, on a refusal, the error's name. Run by .github/workflows/qf-sync-check.yml. Never prints a token, a header,
// an id or any of a reply's text.
const OAUTH = 'https://prelive-oauth2.quran.foundation/oauth2/token';
const SYNC = 'https://apis-prelive.quran.foundation/content/api/v4/resources/sync';

const { QF_CLIENT_ID: id, QF_CLIENT_SECRET: secret, QF_CONTENT_SCOPE: scope } = process.env;
if (!id || !secret) {
  console.log('QF_CLIENT_ID or QF_CLIENT_SECRET is missing from the staging environment.');
  process.exit(1);
}

// Content Sync has its own scope, which new server apps hold by default but must ask for (quran/qf-api-docs, contracts/content-scopes).
// Apps that hold the older "content" ask for that alone.
const base = scope || 'content.quran.read content.audio.read content.metadata.read content.translations.read content.tafsirs.read';
const ask = base.split(' ').includes('content') ? base : `${base} content.sync.read`;

/** A fixed word from an error answer (invalid_scope, insufficient_scope…), or "" if there isn't one. */
const errorName = (body) => {
  for (const key of ['error', 'type', 'code']) {
    const value = body?.[key] ?? body?.error?.[key];
    if (typeof value === 'string') return value.toLowerCase().replace(/[^a-z_]/g, '').slice(0, 40);
  }
  return '';
};

const words = async (response) => errorName(await response.json().catch(() => ({})));

const token = await fetch(OAUTH, {
  method: 'POST',
  headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'client_credentials', scope: ask }),
  signal: AbortSignal.timeout(10_000),
});
if (!token.ok) {
  console.log(`token: ${token.status} ${await words(token)}`.trim());
  process.exit(1);
}
const { access_token: value } = await token.json();
if (value) console.log(`::add-mask::${value}`);
console.log(`token: ${token.status}`);

const sync = await fetch(SYNC, { headers: { 'x-auth-token': value ?? '', 'x-client-id': id }, signal: AbortSignal.timeout(15_000) });
console.log(`resources/sync: ${sync.status}${sync.ok ? '' : ' ' + (await words(sync))}`.trimEnd());
// Read and dropped, so nothing of it reaches the log.
if (sync.ok) await sync.arrayBuffer();
process.exit(sync.ok ? 0 : 1);
