// D-08: makes a VAPID key pair for web push. Run it once on your own computer:
//   node scripts/vapid-keys.mjs
// Then, in GitHub > Settings > Environments > staging (and later production):
//   variable VAPID_PUBLIC_KEY  = the public key printed below
//   secret   VAPID_PRIVATE_KEY = the private key printed below (never paste it anywhere else)
// Changing the pair later means every device has to turn notifications on again.
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
console.log(`VAPID_PUBLIC_KEY=${b64url(raw)}`);
console.log(`VAPID_PRIVATE_KEY=${jwk.d}`);
