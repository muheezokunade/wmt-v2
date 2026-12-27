// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { authUnused, routerBuild, SLIM_ADMIN, UNUSED_AUTH } from './todayRoom';

// TODAY-ROOM (#830, 27 Dec): what the build leaves out of the sign-in client must stay unused by the installed packages.
const auth = fileURLToPath(new URL('../../node_modules/@supabase/auth-js/dist/module/', import.meta.url));
const client = readFileSync(`${auth}GoTrueClient.js`, 'utf8');
const stub = readFileSync(fileURLToPath(new URL('../../src/lib/authUnused.ts', import.meta.url)), 'utf8');
const importedFrom = (file) => {
  const m = client.match(new RegExp(`import \\{([^}]*)\\} from '${file.replace(/\//g, '\\/')}'`));
  return m ? m[1].split(',').map((x) => x.trim()).filter(Boolean) : [];
};

describe('TODAY-ROOM', () => {
  it('the stand-in exports every name the sign-in client takes from passkeys and wallet sign-in', () => {
    for (const file of UNUSED_AUTH) {
      const names = importedFrom(file);
      expect(names.length, file).toBeGreaterThan(0);
      for (const name of names) expect(stub, `${name} from ${file}`).toMatch(new RegExp(`export (const|class|function) ${name}\\b`));
    }
  });

  it('the sign-in client only ever calls signOut on the admin API, and the slim one has it', () => {
    const calls = [...client.matchAll(/this\.admin\.(\w+)/g)].map((m) => m[1]);
    expect(new Set(calls)).toEqual(new Set(['signOut']));
    expect(SLIM_ADMIN).toMatch(/async signOut\(jwt, scope = SIGN_OUT_SCOPES\[0\]\)/);
    expect(SLIM_ADMIN).toMatch(/\/logout\?scope=/);
  });

  it('the app never uses passkeys, wallet sign-in or the admin API itself', () => {
    const mfa = readFileSync(fileURLToPath(new URL('../../src/lib/auth/mfa.ts', import.meta.url)), 'utf8');
    expect(mfa).toMatch(/factorType: 'totp'/);
    expect(mfa).not.toMatch(/webauthn/i);
  });

  it('swaps them only for imports from inside @supabase/auth-js', () => {
    const plugin = authUnused();
    const resolve = (source, importer) => plugin.resolveId.call({}, source, importer);
    expect(resolve('./lib/webauthn', `${auth}GoTrueClient.js`)).toMatch(/src\/lib\/authUnused\.ts$/);
    expect(resolve('./lib/web3/ethereum', `${auth}GoTrueClient.js`)).toMatch(/src\/lib\/authUnused\.ts$/);
    expect(resolve('./GoTrueAdminApi', `${auth}GoTrueClient.js`)).toBe(`${auth}GoTrueAdminApi.slim.js`);
    expect(resolve('./GoTrueAdminApi', `${auth}index.js`)).toBeNull();
    expect(resolve('./lib/webauthn', '/app/src/somewhere.ts')).toBeNull();
    expect(plugin.load.call({}, `${auth}GoTrueAdminApi.slim.js`)).toBe(SLIM_ADMIN);
  });

  it('react-router: its production build is where the app build looks, and tests keep the development one', () => {
    const dir = fileURLToPath(new URL('../../node_modules/react-router/dist/production/', import.meta.url));
    for (const file of ['index.mjs', 'dom-export.mjs']) expect(readFileSync(dir + file, 'utf8')).toMatch(/react-router v\d/);
    expect(routerBuild(false)).toEqual([]);
    expect(routerBuild(true), 'under vitest').toEqual([]);
  });
});
