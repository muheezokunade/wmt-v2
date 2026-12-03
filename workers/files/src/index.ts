import * as Sentry from '@sentry/cloudflare';
import { AwsClient } from 'aws4fetch';
import { handle, type Env, type Storage } from './handler';

/** R2 through its S3 API, signed with the bucket's access keys (Worker secrets). */
function r2(env: Env): Storage {
  const client = new AwsClient({
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    service: 's3',
    region: 'auto',
  });
  const objectUrl = (key: string) =>
    `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;

  return {
    async put(key, body, contentType) {
      const response = await client.fetch(objectUrl(key), {
        method: 'PUT',
        body,
        headers: { 'Content-Type': contentType, 'Content-Length': String(body.byteLength) },
      });
      return response.ok;
    },
    async get(key) {
      const response = await client.fetch(objectUrl(key), { method: 'GET' });
      if (!response.ok || !response.body) return null;
      const length = response.headers.get('Content-Length');
      return {
        body: response.body,
        contentType: response.headers.get('Content-Type') ?? 'application/octet-stream',
        size: length ? Number(length) : null,
      };
    },
    async signedGetUrl(key, seconds) {
      const signed = await client.sign(new Request(`${objectUrl(key)}?X-Amz-Expires=${seconds}`, { method: 'GET' }), {
        aws: { signQuery: true },
      });
      return signed.url;
    },
  };
}

const withoutQuery = (url: string | undefined) => url?.replace(/[?#].*$/, '');

// F-08: errors go to Sentry (project wmt-v2-workers, EU), tagged staging or production. No
// personal data: no headers (they carry the member's sign-in token), bodies, cookies or query.
export default Sentry.withSentry(
  (env: Env) =>
    env.SENTRY_DSN
      ? {
          dsn: env.SENTRY_DSN,
          environment: env.SENTRY_ENVIRONMENT ?? 'development',
          tracesSampleRate: 0,
          dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
          beforeSend(event) {
            if (event.request) {
              event.request.url = withoutQuery(event.request.url);
              delete event.request.headers;
              delete event.request.cookies;
              delete event.request.data;
              delete event.request.query_string;
            }
            delete event.user;
            return event;
          },
        }
      : undefined,
  {
    async fetch(request: Request, env: Env): Promise<Response> {
      // Staging only: one labelled error to check that reports arrive (F-08 Done-when).
      if (env.SENTRY_TEST_ROUTE === 'true' && new URL(request.url).pathname === '/v1/debug/sentry') {
        throw new Error(`WMT files Worker test error ${new Date().toISOString()}`);
      }
      return handle(request, env, r2(env));
    },
  },
);
