// OLD-MEDIA: the whole script on made-up posts, with a stand-in for the old app and for v2's store, on a LOCAL database with
// every update in place. It clears up after itself. Never a real database, and nothing here reaches the internet.
//   TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node --test scripts/migration/old-media.node-check.mjs
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { kindOf, main, openDb, refused } from './old-media.mjs';

const DB_URL = process.env.TEST_DB_URL ?? '';
if (!/@(127\.0\.0\.1|localhost):/.test(DB_URL)) throw new Error('TEST_DB_URL is needed, and only a local database.');

const head = {
  jpg: [0xff, 0xd8, 0xff, 0xe0], png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], webm: [0x1a, 0x45, 0xdf, 0xa3],
  webp: [...Buffer.from('RIFF0000WEBP')], m4a: [...Buffer.from('0000ftypM4A ')], heic: [...Buffer.from('0000ftypheic')], page: [...Buffer.from('<html>')],
};
const made = (kind, size = 2000) => Buffer.concat([Buffer.from(head[kind]), Buffer.alloc(size - head[kind].length, 7)]);
const ID = (n) => `7b000000-0000-4000-8000-0000000000${n}`;
const [MEMBER, OLD] = [ID('01'), ID('02')];
const rant = (n) => ID(`1${n}`);
const at = (n, name) => `${OLD}/${rant(n)}/${name}`;

// What the old app holds. Post 2's last photo is an iPhone's own kind, post 5's file is gone, post 6's note is a web page.
const oldFiles = {
  [`rant-voice-notes/${at(1, "it's a note.webm")}`]: made('webm', 5000),
  [`rant-images/${at(2, 'a.jpg')}`]: made('jpg'), [`rant-images/${at(2, 'b.png')}`]: made('png', 3000), [`rant-images/${at(2, 'c.webp')}`]: made('webp'), [`rant-images/${at(2, 'd.jpg')}`]: made('heic'),
  [`rant-voice-notes/${at(3, 'n.m4a')}`]: made('m4a'), [`rant-images/${at(3, 'p.jpg')}`]: made('jpg'),
  [`rant-images/${at(4, 'x.jpg')}`]: made('jpg'),
  [`rant-voice-notes/${at(6, 'n.webm')}`]: made('page'),
  [`rant-images/${at(7, 'z.jpg')}`]: made('jpg'),
};
const store = new Map();
const seen = { old: [], store: [], signIns: 0 };
let storeRefuses = {};   // which PUT, and with what
let tokenGoodFor = Infinity;

const body = async (request) => { const parts = []; for await (const p of request) parts.push(p); return Buffer.concat(parts); };
const oldServer = createServer(async (request, response) => {
  const path = decodeURIComponent(request.url);
  seen.old.push(request.method);
  if (path.startsWith('/auth/v1/token')) {
    const who = JSON.parse(await body(request));
    seen.signIns += 1;
    response.writeHead(who.password === 'right' ? 200 : 400).end(JSON.stringify(who.password === 'right' ? { access_token: `t${seen.signIns}` } : {}));
    return;
  }
  if (request.headers.authorization !== `Bearer t${seen.signIns}` || (tokenGoodFor -= 1) < 0) {
    tokenGoodFor = Infinity;
    return void response.writeHead(400).end(JSON.stringify({ statusCode: '403', error: 'Unauthorized', message: 'jwt expired' }));
  }
  const file = oldFiles[path.replace('/storage/v1/object/authenticated/', '')];
  if (!file) return void response.writeHead(400).end(JSON.stringify({ statusCode: '404', error: 'not_found', message: 'Object not found' }));
  response.writeHead(200).end(file);
});
const storeServer = createServer(async (request, response) => {
  const key = request.url.replace('/made-up-bucket/', '');
  const bytes = await body(request);
  seen.store.push(request.method);
  assert.match(request.headers.authorization ?? '', /^AWS4-HMAC-SHA256 Credential=made-up-id\//);
  if (request.method === 'PUT') {
    const no = storeRefuses[seen.store.filter((m) => m === 'PUT').length];
    if (no) return void response.writeHead(no).end();
    store.set(key, { bytes, type: request.headers['content-type'] });
    return void response.writeHead(200).end();
  }
  if (request.method === 'DELETE') { store.delete(key); return void response.writeHead(204).end(); }
  const has = store.get(key);
  response.writeHead(has ? 200 : 404, has ? { 'content-length': has.bytes.length } : {}).end();
});

let db;
let env;
const listen = (server) => new Promise((done) => { server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${server.address().port}`)); });
const clear = async () => {
  await db.ask(`delete from migration.id_map where old_id like '7b000000-%' or new_id::text like '7b000000-%'`);
  await db.ask(`delete from migration.old_rants where user_id = '${OLD}'`);
  await db.ask(`delete from auth.users where id = '${MEMBER}'`);
};
const run = async (...args) => {
  const lines = [];
  const code = await main(args, env, (text) => lines.push(text));
  return { code, text: lines.join('\n') };
};
const posts = () => db.ask(`select right(im.old_id, 1) || ' ' || coalesce(f.kind || ' ' || f.mime || ' ' || f.size_bytes || ' ' || coalesce(f.duration_seconds::text, '-'), 'none') || ' +' || cardinality(p.extra_file_ids)
  from migration.id_map im join public.community_posts p on p.id = im.new_id left join public.files f on f.id = p.file_id where im.old_table = 'rants' and p.author_id = '${MEMBER}' order by 1`);

before(async () => {
  db = openDb(DB_URL);
  await clear();
  assert.deepEqual(await db.ask(`select count(*) from migration.old_rants`), ['0'], 'a database with real old posts in it is not for this test');
  env = { DB_URL, OLD_APP_URL: await listen(oldServer), OLD_APP_ANON_KEY: 'made-up', OLD_MEDIA_EMAIL: 'reader@example.test', OLD_MEDIA_PASSWORD: 'right',
    R2_ACCOUNT_ID: 'made-up', R2_BUCKET: 'made-up-bucket', R2_ACCESS_KEY_ID: 'made-up-id', R2_SECRET_ACCESS_KEY: 'made-up-secret', R2_ENDPOINT: await listen(storeServer) };
  await db.ask(`insert into auth.users (id, email) values ('${MEMBER}', 'old-media@example.test')`);
  await db.ask(`insert into public.profiles (id) values ('${MEMBER}') on conflict do nothing`);
  await db.ask(`insert into public.memberships (space_id, user_id, role) select id, '${MEMBER}', 'member' from public.spaces where slug = 'wmt' on conflict do nothing`);
  // 1 a voice note · 2 four photos · 3 a voice note and a photo · 4 never moved · 5 its file is gone · 6 not a note at all · 7 five photos
  const old = [[1, "it's a note.webm", []], [2, null, ['a.jpg', 'b.png', 'c.webp', 'd.jpg']], [3, 'n.m4a', ['p.jpg']], [4, null, ['x.jpg']], [5, null, ['gone.jpg']], [6, 'n.webm', []], [7, null, ['z.jpg', 'z2.jpg', 'z3.jpg', 'z4.jpg', 'z5.jpg']]];
  for (const [n, voice, photos] of old) {
    await db.ask(`insert into migration.old_rants (id, user_id, text, is_anonymous, status, created_at, audio_path, audio_duration_seconds, audio_mime_type, image_paths)
      values ('${rant(n)}', '${OLD}', 'Old post ${n}', false, 'active', '2026-11-0${n} 10:00+00', ${voice ? `'${at(n, voice).replaceAll("'", "''")}', 42, 'audio/webm;codecs=opus'` : 'null, null, null'}, array[${photos.map((p) => `'${at(n, p)}'`).join(',')}]::text[])`);
    if (n === 4) continue;
    await db.ask(`insert into public.community_posts (id, space_id, author_id, kind, body, anonymous, created_at, moved_from_old) select '${ID(`2${n}`)}', id, '${MEMBER}', 'rant', 'Old post ${n}', false, '2026-11-0${n} 10:00+00', true from public.spaces where slug = 'wmt'`);
    await db.ask(`insert into migration.id_map (old_table, old_id, new_id) values ('rants', '${rant(n)}', '${ID(`2${n}`)}')`);
  }
});
after(async () => { await clear(); await db.close(); oldServer.close(); storeServer.close(); });

test('a file is what its first bytes say, and only a kind v2 can show', () => {
  assert.equal(kindOf(made('m4a')), 'audio/mp4');
  assert.equal(kindOf(made('heic')), null);
  assert.equal(refused(made('jpg'), 'rant-voice-notes'), 'wrong_type');
  assert.equal(refused(Buffer.alloc(0), 'rant-images'), 'empty');
  assert.equal(refused(made('jpg', 10 * 1024 * 1024 + 1), 'rant-images'), 'too_big');
  assert.equal(refused(made('webp'), 'rant-images'), null);
});

test('counts only: no old file is opened, nothing is written', async () => {
  const { code, text } = await run();
  assert.equal(code, 0);
  assert.match(text, /photos, to copy: 9\n/);
  assert.match(text, /photos, no room on the post: 2\n/);
  assert.match(text, /photos, post not in v2: 1\n/);
  assert.match(text, /voice notes, to copy: 3\n/);
  assert.deepEqual([seen.old.length, seen.store.length], [0, 0]);
});

test('a look opens every file and says what would not come, and writes nothing', async () => {
  const { code, text } = await run('--look');
  assert.equal(code, 0);
  assert.match(text, /ready: 6\n/);
  assert.match(text, /not in the old app: 4\n/);   // post 5's one, and three of post 7's
  assert.match(text, /wrong type: 2\n/);           // the iPhone photo and the web page
  assert.equal(seen.store.length, 0);
  assert.deepEqual([...new Set(await posts())].filter((p) => !p.endsWith('none +0')), []);
});

test('the wrong password, or an account that may open nothing, stops it', async () => {
  await assert.rejects(main(['--look'], { ...env, OLD_MEDIA_PASSWORD: 'wrong' }, () => {}), /old_app_sign_in_refused/);
  await assert.rejects(main(['--copy'], { ...env, R2_BUCKET: '' }, () => {}), /needs R2_BUCKET/);
});

test('a hiccup is tried again; a copy the store refuses leaves the post as it was, and the next run goes on from there', async () => {
  storeRefuses = { 1: 500, 4: 403 };
  tokenGoodFor = 4;   // and the sign-in runs out half way
  const first = await run('--copy');
  storeRefuses = {};
  assert.equal(first.code, 1);
  assert.match(first.text, /failed store 403: 1\n/);
  assert.match(first.text, /copied: 5\n/);
  assert.match(first.text, /NOT OK/);
  assert.equal(store.size, 5);

  const second = await run('--copy');
  assert.equal(second.code, 0);
  assert.match(second.text, /Copied now:\n {2}copied: 1\n/);
  assert.match(second.text, /Check, every file copied so far:\n {2}right: 6\nOK\./);
  assert.deepEqual(await posts(), ['1 community_voice_note audio/webm 5000 42 +0', '2 post_image image/jpeg 2000 - +2', '3 community_voice_note audio/mp4 2000 42 +0', '5 none +0', '6 none +0', '7 post_image image/jpeg 2000 - +0']);
  // The photos after the first keep their old order, though the second one came last.
  assert.deepEqual(await db.ask(`select string_agg(f.mime, ' ' order by x.n) from public.community_posts p cross join unnest(p.extra_file_ids) with ordinality x(id, n) join public.files f on f.id = x.id where p.id = '${ID('22')}'`), ['image/png image/webp']);
  assert.deepEqual([...new Set([...store.values()].map((f) => f.type))].sort(), ['audio/mp4', 'audio/webm', 'image/jpeg', 'image/png', 'image/webp']);
});

test('a third run copies nothing more; the check notices a lost and a cut-short file', async () => {
  const puts = seen.store.filter((m) => m === 'PUT').length;
  assert.equal((await run('--copy')).code, 0);
  assert.equal(seen.store.filter((m) => m === 'PUT').length, puts);
  const [lost, cut] = [...store.keys()];
  store.delete(lost);
  store.set(cut, { ...store.get(cut), bytes: Buffer.alloc(5) });
  const { code, text } = await run('--check');
  assert.equal(code, 1);
  assert.match(text, /missing from the store: 1\n/);
  assert.match(text, /wrong size: 1\n/);
  assert.match(text, /right: 4\n/);
});

test('it never writes to the old app, and never prints a path, an id or an address', async () => {
  assert.deepEqual([...new Set(seen.old)].sort(), ['GET', 'POST']);   // POST is the sign-in alone
  assert.equal(seen.old.filter((m) => m === 'POST').length, seen.signIns);
  const { text } = await run('--look');
  assert.doesNotMatch(text, /7b000000|example\.test|127\.0\.0\.1|\.jpg|\.webm/);
});
