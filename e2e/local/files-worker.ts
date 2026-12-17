/**
 * AP-04: the files Worker for the local browser tests (e2e-local.yml), never deployed.
 * It runs the real handler (sign-in, the service-role upload record, size, type and length checks) against the
 * runner's own Supabase; only R2 is swapped for memory, the way workers/files' unit tests do.
 * A play link points back here (/__local/<key>), so a voice note or proof plays in the test.
 */
import { handle, type Env, type Storage } from '../../workers/files/src/handler';

type Stored = { body: ArrayBuffer; contentType: string };
const objects = new Map<string, Stored>();

function memory(base: string): Storage {
  return {
    async put(key, body, contentType) {
      objects.set(key, { body, contentType });
      return true;
    },
    async get(key) {
      const object = objects.get(key);
      return object ? { body: object.body, contentType: object.contentType, size: object.body.byteLength } : null;
    },
    async signedGetUrl(key) {
      return `${base}/__local/${key.split('/').map(encodeURIComponent).join('/')}`;
    },
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/__local/')) {
      const key = url.pathname.slice('/__local/'.length).split('/').map(decodeURIComponent).join('/');
      const object = objects.get(key);
      return object
        ? new Response(object.body, { headers: { 'Content-Type': object.contentType, 'Access-Control-Allow-Origin': '*' } })
        : new Response('not found', { status: 404 });
    }
    return handle(request, env, memory(url.origin));
  },
};
