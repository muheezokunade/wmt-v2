/**
 * wmt-push-sink (staging only): a stand-in for a browser's push service, for the F-02 step 2 drill
 * (#478). The staging notify Worker sends the drill's synthetic reminders here instead of to Apple,
 * Google or Mozilla. A real push service answers 201 Created to an accepted message; so does this.
 * It reads nothing from the request and stores nothing, so it holds no member data.
 */
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export default {
  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/v1/health') return json({ ok: true }, 200);
    if (request.method !== 'POST' || !path.startsWith('/drill/')) return json({ error: 'not found' }, 404);
    return new Response(null, { status: 201 });
  },
};
