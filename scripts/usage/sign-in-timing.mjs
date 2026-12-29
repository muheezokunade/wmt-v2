// SIGN-IN-TIMING (29 Dec): how long Supabase takes to answer each sign-in request, from its own request log. Read-only.
// It separates the server's time (Auth and the mail service) from the phone's (the robot check and the connection).
// Printed: path, status, how many, and the spread in milliseconds. Never an address, a person, an IP or a time of day.
import { pathToFileURL } from 'node:url';

export const SQL = `select r.path as path, res.status_code as status, count(*) as n,
  approx_quantiles(res.origin_time, 100)[offset(50)] as p50,
  approx_quantiles(res.origin_time, 100)[offset(90)] as p90,
  max(res.origin_time) as slowest
from edge_logs
cross join unnest(metadata) as m
cross join unnest(m.request) as r
cross join unnest(m.response) as res
where r.method = 'POST' and r.path in ('/auth/v1/otp', '/auth/v1/verify', '/auth/v1/token')
group by path, status order by path, status`;

/** One line for each path and status; anything that isn't one of the three paths or a number is left out. */
export function lines(rows) {
  const ms = (v) => (Number.isFinite(Number(v)) ? `${Math.round(Number(v))} ms` : '?');
  return (rows ?? [])
    .filter((r) => /^\/auth\/v1\/(otp|verify|token)$/.test(String(r.path)) && Number.isInteger(Number(r.status)))
    .map((r) => `${r.path} ${Number(r.status)}: ${Number(r.n)} · half within ${ms(r.p50)} · nine in ten within ${ms(r.p90)} · slowest ${ms(r.slowest)}`);
}

async function main() {
  const { PROJECT_REF: ref, SUPABASE_ACCESS_TOKEN: token, HOURS } = process.env;
  if (!/^[a-z]{20}$/.test(ref ?? '') || !token) throw new Error('PROJECT_REF and SUPABASE_ACCESS_TOKEN are needed');
  const hours = Math.min(24, Math.max(1, Number(HOURS) || 24));
  const end = new Date();
  const start = new Date(end.getTime() - hours * 3600e3);
  const q = new URLSearchParams({ sql: SQL, iso_timestamp_start: start.toISOString(), iso_timestamp_end: end.toISOString() });
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/analytics/endpoints/logs.all?${q}`, {
    headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`The log answered HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error('The log refused the question');
  const out = lines(body.result);
  console.log(`The last ${hours} hours:`);
  console.log(out.length ? out.join('\n') : 'No sign-in requests in the log.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.log(`::error::${e.message}`); process.exitCode = 1; });
}
