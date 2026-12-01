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

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env, r2(env));
  },
};
