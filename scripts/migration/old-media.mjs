// OLD-MEDIA (Reviewer, #830, 24 Dec): the photos and voice notes on moved members' old posts. The posts moved as words only.
//
//   node scripts/migration/old-media.mjs            1. counts only. Opens no old file, writes nothing.
//   node scripts/migration/old-media.mjs --look     2. opens every old file and checks it, in memory. Writes nothing.
//   node scripts/migration/old-media.mjs --copy     3. copies them, then checks every one.
//   node scripts/migration/old-media.mjs --check    the check alone: every copied file is in v2's store, the right size.
//
// 2 and 3 read members' files, so they wait for Muheez's yes. The runbook (docs/runbooks/old-media.md) says what each needs.
//
// One file at a time, all or nothing: the post gets its file and the bytes are stored, or neither. Safe to run again: it goes
// on with what is left. The old app is only read. Nothing is saved on this machine, and only counts are printed: this repo's
// logs are public (LOG-PRIVACY), so never a path, a name, an id or an error's words.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { AwsClient } from 'aws4fetch';

/** The old app's three limits are v2's too: 10 MB a file, five minutes a note, four photos a post. */
export const MAX_BYTES = 10 * 1024 * 1024;

const ascii = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to));
/** What a file really is, from its first bytes, never from what the old app called it. Null: v2 can't play or show it. */
export function kindOf(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && ascii(bytes, 1, 4) === 'PNG') return 'image/png';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'audio/webm';
  if (ascii(bytes, 0, 4) === 'OggS') return 'audio/ogg';
  // The same container holds iPhone photos (HEIC), which v2 can't show.
  if (ascii(bytes, 4, 8) === 'ftyp') return /^(M4A|isom|iso|mp4|dash|M4B)/i.test(ascii(bytes, 8, 12)) ? 'audio/mp4' : null;
  return null;
}

/** Why a file can't come, or null when it can. */
export function refused(bytes, bucket) {
  if (bytes.length === 0) return 'empty';
  if (bytes.length > MAX_BYTES) return 'too_big';
  const kind = kindOf(bytes);
  if (!kind || kind.startsWith('audio/') !== (bucket === 'rant-voice-notes')) return 'wrong_type';
  return null;
}

const quote = (text) => `'${String(text).replaceAll("'", "''")}'`;

/** One psql session. ask() gives a query's rows; a refusal throws its code alone, never its words. */
export function openDb(url) {
  const psql = spawn('psql', [url, '-XqAt', '-F', '\t', '-v', 'VERBOSITY=sqlstate'], { stdio: ['pipe', 'pipe', 'ignore'] });
  const waiting = [];
  let lines = [];
  let ended = false;
  createInterface({ input: psql.stdout }).on('line', (line) => {
    const end = /^__END__ (\S+) (\S+)$/.exec(line);
    if (!end) return void lines.push(line);
    const { done, fail } = waiting.shift();
    if (end[1] === 'true') fail(new Error(`database_${end[2]}`)); else done(lines);
    lines = [];
  });
  const stop = () => { ended = true; for (const w of waiting.splice(0)) w.fail(new Error('database_gone')); };
  psql.on('close', stop);
  psql.on('error', stop);
  psql.stdin.on('error', stop);
  return {
    ask: (sql) => new Promise((done, fail) => {
      if (ended) return void fail(new Error('database_gone'));
      waiting.push({ done, fail });
      psql.stdin.write(`${sql};\n\\echo __END__ :ERROR :SQLSTATE\n`);
    }),
    close: () => new Promise((done) => { psql.on('close', done); psql.stdin.end(); if (ended) done(); }),
  };
}

// Every file on an old post, and where it stands. A v2 post holds one voice note, or up to four photos.
const FILES = `
with f as (
  select r.id, r.user_id, r.repost_of, r.audio_path as path, 'rant-voice-notes' as bucket, 1 as place, r.created_at from migration.old_rants r where nullif(r.audio_path, '') is not null
  union all
  select r.id, r.user_id, r.repost_of, u.path, 'rant-images', u.place::int, r.created_at
    from migration.old_rants r cross join lateral unnest(r.image_paths) with ordinality u(path, place))
select f.id || E'\\t' || f.bucket || E'\\t' ||
       case when done.new_id is not null then 'copied'
            when p.id is null then 'post_not_in_v2'
            when f.repost_of is not null or (f.bucket = 'rant-images' and (f.place > 4 or nullif(r.audio_path, '') is not null)) then 'no_room_on_the_post'
            else 'to_copy' end || E'\\t' || f.path
  from f join migration.old_rants r on r.id = f.id
  left join migration.id_map im on im.old_table = 'rants' and im.old_id = f.id::text
  left join public.community_posts p on p.id = im.new_id
  left join migration.id_map done on done.old_table = 'rant_files' and done.old_id = f.path
 order by f.created_at, f.id, f.place`;

export async function listFiles(db) {
  return (await db.ask(FILES)).map((line) => {
    const [rant, bucket, state, ...path] = line.split('\t');
    return { rant, bucket, state, path: path.join('\t') };
  });
}

/** The old app's files, read as one ordinary signed-in account of it. */
export function oldApp({ url, key, email, password }, fetcher = fetch) {
  let token = null;
  const signIn = async () => {
    const response = await fetcher(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
    });
    token = response.ok ? (await response.json()).access_token : null;
    if (!token) throw new Error('old_app_sign_in_refused');
  };
  return {
    /** The bytes, or null when the old app has no such file for this account. */
    async read(bucket, path) {
      for (let again = 0; ; again += 1) {
        if (!token) await signIn();
        const address = `${url}/storage/v1/object/authenticated/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
        const response = await fetcher(address, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
        if (response.ok) return new Uint8Array(await response.arrayBuffer());
        const why = await response.json().catch(() => ({}));
        if (response.status === 404 || String(why.statusCode) === '404') return null;
        if (again >= 2) throw new Error(`old_app_${response.status}`);
        // The sign-in lasts an hour. Anything else: a moment, then once more.
        if (response.status === 401 || response.status === 403 || response.status === 400) token = null;
        else await new Promise((done) => setTimeout(done, 1000 * (again + 1)));
      }
    },
  };
}

/** v2's private file store (R2). */
export function newStore({ endpoint, bucket, id, secret }) {
  const aws = new AwsClient({ accessKeyId: id, secretAccessKey: secret, service: 's3', region: 'auto' });
  const at = (key) => `${endpoint}/${bucket}/${key}`;
  return {
    async put(key, body, mime) {
      const response = await aws.fetch(at(key), { method: 'PUT', body, headers: { 'Content-Type': mime } });
      if (!response.ok) throw new Error(`store_${response.status}`);
    },
    /** Its size, or null when it isn't there. */
    async size(key) {
      const response = await aws.fetch(at(key), { method: 'HEAD' });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`store_${response.status}`);
      return Number(response.headers.get('content-length'));
    },
    remove: (key) => aws.fetch(at(key), { method: 'DELETE' }).then(() => undefined, () => undefined),
  };
}

const add = (counts, what) => { counts[what] = (counts[what] ?? 0) + 1; };

/** Opens every file that is still to copy, and copies it when there is a store. */
export async function takeAcross(db, files, old, store) {
  const counts = {};
  let inARow = 0;
  for (const file of files.filter((f) => f.state === 'to_copy')) {
    let bytes;
    try {
      bytes = await old.read(file.bucket, file.path);
    } catch (error) {
      if (error.message === 'old_app_sign_in_refused') throw error;
      add(counts, `failed_${/^old_app_/.test(error.message) ? error.message : 'no_answer'}`);
      continue;
    }
    inARow = bytes ? 0 : inARow + 1;
    // The old app says "not found" for a file this account may not open, too.
    if (inARow === 10 && !Object.keys(counts).some((k) => k !== 'not_in_the_old_app')) throw new Error('old_app_shows_this_account_no_files');
    const why = bytes ? refused(bytes, file.bucket) : 'not_in_the_old_app';
    if (why) { add(counts, why); continue; }
    if (!store) { add(counts, 'ready'); continue; }

    let key = null;
    let saved = false;
    try {
      await db.ask('begin');
      const mime = kindOf(bytes);
      const [row] = await db.ask(`select (x ->> 'file_id') || E'\\t' || (x ->> 'r2_key') from migration.attach_rant_file(${quote(file.rant)}, ${quote(file.path)}, ${quote(mime)}, ${bytes.length}) x`);
      const [id, r2Key] = row.split('\t');
      key = r2Key;
      await store.put(key, bytes, mime);
      saved = true;
      await db.ask(`select public.file_stored(${quote(id)})`);
      await db.ask('commit');
      add(counts, 'copied');
    } catch (error) {
      await db.ask('rollback').catch(() => undefined);
      if (saved) await store.remove(key);
      add(counts, `failed_${/^(store|database)_/.test(error.message) ? error.message : 'no_answer'}`);
      if (error.message === 'database_gone') break;
    }
  }
  return counts;
}

/** Every copied file is in the store, whole, and on its post. */
export async function checkAll(db, store) {
  const counts = {};
  const rows = await db.ask(`
    select f.r2_key || E'\\t' || f.size_bytes || E'\\t' ||
           (f.stored_at is not null and exists (select 1 from public.community_posts p where p.file_id = f.id or f.id = any (p.extra_file_ids)))
      from migration.id_map im join public.files f on f.id = im.new_id where im.old_table = 'rant_files' order by f.r2_key`);
  for (const row of rows) {
    const [key, bytes, onItsPost] = row.split('\t');
    const size = await store.size(key);
    add(counts, size === null ? 'missing_from_the_store' : size !== Number(bytes) ? 'wrong_size' : onItsPost === 'true' ? 'right' : 'not_on_its_post');
  }
  return counts;
}

const need = (env, names) => {
  const missing = names.filter((n) => !env[n]);
  if (missing.length) throw new Error(`needs ${missing.join(', ')}`);
};
const table = (title, counts) => [title, ...(Object.keys(counts).length ? Object.entries(counts).sort().map(([what, n]) => `  ${what.replaceAll('_', ' ')}: ${n}`) : ['  none'])].join('\n');

export async function main(args, env, print = console.log) {
  const mode = args[0] ?? '--counts';
  if (args.length > 1 || !['--counts', '--look', '--copy', '--check'].includes(mode)) throw new Error('use --counts, --look, --copy or --check');
  const looks = mode === '--look' || mode === '--copy';
  const stores = mode === '--copy' || mode === '--check';
  need(env, ['DB_URL', ...(looks ? ['OLD_APP_URL', 'OLD_APP_ANON_KEY', 'OLD_MEDIA_EMAIL', 'OLD_MEDIA_PASSWORD'] : []),
    ...(stores ? ['R2_ACCOUNT_ID', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'] : [])]);
  const db = openDb(env.DB_URL);
  try {
    const store = stores ? newStore({ endpoint: env.R2_ENDPOINT || `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, bucket: env.R2_BUCKET, id: env.R2_ACCESS_KEY_ID, secret: env.R2_SECRET_ACCESS_KEY }) : null;
    const count = (files) => {
      const now = {};
      for (const f of files) add(now, `${f.bucket === 'rant-images' ? 'photos' : 'voice notes'}, ${f.state}`);
      return now;
    };
    const files = await listFiles(db);
    print(table('Files on old posts:', count(files)));
    let good = true;
    if (looks) {
      const old = oldApp({ url: env.OLD_APP_URL.replace(/\/$/, ''), key: env.OLD_APP_ANON_KEY, email: env.OLD_MEDIA_EMAIL, password: env.OLD_MEDIA_PASSWORD });
      const done = await takeAcross(db, files, old, mode === '--copy' ? store : null);
      print(table(mode === '--copy' ? 'Copied now:' : 'Opened, nothing written:', done));
      if (mode === '--copy') print(table('Files on old posts, after:', count(await listFiles(db))));
      good = !Object.keys(done).some((what) => what.startsWith('failed_'));
    }
    if (stores) {
      const checked = await checkAll(db, store);
      print(table('Check, every file copied so far:', checked));
      good = good && Object.keys(checked).every((what) => what === 'right');
    }
    print(good ? 'OK.' : 'NOT OK: something above failed. Run it again: it goes on with what is left.');
    return good ? 0 : 1;
  } finally {
    await db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2), process.env).then((code) => { process.exitCode = code; }, (error) => {
    // Our own short codes only: a network error's words can hold an address.
    console.error(/^(needs |use |old_app_|store_|database_)/.test(error.message) ? `Stopped: ${error.message}` : 'Stopped: no answer from a service');
    process.exitCode = 1;
  });
}
