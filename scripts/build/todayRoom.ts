import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/**
 * TODAY-ROOM (Reviewer, #830 27 Dec): Today's first download had 0.1 KB left under its limit. Three things it loaded and never
 * used, with nothing changed on screen. scripts/build/todayRoom.test.mjs checks each against the installed packages, so an
 * upgrade that starts using one of them fails the tests instead of a member.
 */

/**
 * react-router's package sends every bundler its development build, with its warnings and checks. Its production build sits
 * beside it, the same code without them. App builds take that one; tests and `vite dev` keep the development build.
 */
const routerDir = fileURLToPath(new URL('../../node_modules/react-router/dist/production/', import.meta.url));
export const routerBuild = (building: boolean) => (building && !process.env.VITEST
  ? [{ find: /^react-router$/, replacement: `${routerDir}index.mjs` }, { find: /^react-router\/dom$/, replacement: `${routerDir}dom-export.mjs` }]
  : []);

/** Parts of @supabase/auth-js this app never uses (src/lib/authUnused.ts): passkeys and sign-in with a wallet. */
export const UNUSED_AUTH = ['./lib/webauthn', './lib/web3/ethereum'];
const authStub = fileURLToPath(new URL('../../src/lib/authUnused.ts', import.meta.url));

/** The auth admin API is for servers with the secret key; the sign-in client only ever calls its signOut, kept as written. */
export const SLIM_ADMIN = `import { _request } from './lib/fetch';
import { resolveFetch } from './lib/helpers';
import { SIGN_OUT_SCOPES } from './lib/types';
import { isAuthError } from './lib/errors';
const off = () => { throw new Error('The Supabase auth admin API is left out of this app (vite.config.ts, TODAY-ROOM): it needs the secret key.'); };
export default class GoTrueAdminApi {
  constructor({ url = '', headers = {}, fetch, experimental }) {
    this.url = url; this.headers = headers; this.fetch = resolveFetch(fetch); this.experimental = experimental ?? {};
    this.mfa = { listFactors: off, deleteFactor: off };
    this.oauth = { listClients: off, createClient: off, getClient: off, updateClient: off, deleteClient: off, regenerateClientSecret: off };
  }
  async signOut(jwt, scope = SIGN_OUT_SCOPES[0]) {
    if (SIGN_OUT_SCOPES.indexOf(scope) < 0) throw new Error('@supabase/auth-js: Parameter scope must be one of ' + SIGN_OUT_SCOPES.join(', '));
    try {
      await _request(this.fetch, 'POST', this.url + '/logout?scope=' + scope, { headers: this.headers, jwt, noResolveJson: true });
      return { data: null, error: null };
    } catch (error) {
      if (isAuthError(error)) return { data: null, error };
      throw error;
    }
  }
}
`;

/** Swaps them in, only for imports from inside @supabase/auth-js. */
export function authUnused(): Plugin {
  return {
    name: 'wmt-auth-unused',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer?.includes('@supabase/auth-js')) return null;
      if (UNUSED_AUTH.includes(source)) return authStub;
      // Beside the real file, so its own imports resolve as before.
      if (source === './GoTrueAdminApi' && importer.endsWith('GoTrueClient.js')) return importer.replace(/GoTrueClient\.js$/, 'GoTrueAdminApi.slim.js');
      return null;
    },
    load(id) {
      return id.endsWith('GoTrueAdminApi.slim.js') ? SLIM_ADMIN : null;
    },
  };
}
