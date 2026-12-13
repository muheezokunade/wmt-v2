import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const day = 86400000;
export function stagingBase(ref) {
  if (ref !== 'ymyijyrbcnudogecvacd') throw new Error('A-06 requires WMT staging');
  return 'https://api.supabase.com/v1/projects/' + ref;
}

const limits = {
  Free: { size: 350000000, traffic: 3500000000, allowance: '500 MB' },
  Pro: { size: 5600000000, traffic: 175000000000, allowance: '8 GB' },
};

export function sampleConfig(target, ref, plan = 'free') {
  if (target === 'staging' && plan === 'free') return { base: stagingBase(ref), plan: 'Free' };
  if (target !== 'production' || ref !== 'hnrqxljywcecfucvtyrh' || !['free', 'pro'].includes(plan)) {
    throw new Error('Unexpected A-06 project or capacity plan');
  }
  return { base: 'https://api.supabase.com/v1/projects/' + ref, plan: plan === 'pro' ? 'Pro' : 'Free' };
}

function count(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid usage counter');
  return value;
}

export function parseMetrics(text) {
  let tx, boot;
  for (const line of text.split('\n')) {
    const sample = /^(node_network_transmit_bytes_total|node_boot_time_seconds)(\{.*\})?\s+(\S+)/.exec(line);
    if (!sample) continue;
    const value = count(Number(sample[3]));
    if (sample[1] === 'node_boot_time_seconds') boot = value;
    else if (!/device="lo"/.test(sample[2])) tx = (tx ?? 0) + value;
  }
  return { tx: count(tx), boot: boot ?? null };
}

export function evaluate(now, old, plan = 'Free') {
  const { size, traffic, allowance } = limits[plan];
  const alerts = [];
  if (count(now.bytes) >= size) alerts.push('Database at or above 70% of ' + allowance);
  const elapsed = count(now.at) - old?.at;
  const delta = count(now.tx) - old?.tx;
  const usable = old && now.boot === old.boot && Number.isSafeInteger(old.tx) && old.tx >= 0 &&
    Number.isSafeInteger(old.at) && elapsed >= day / 2 && elapsed <= 2 * day && delta >= 0;
  const month = usable ? Math.round(delta * (30 * day / elapsed)) : null;
  if (month !== null && month >= traffic) alerts.push('Projected DB network traffic at or above 70% of the ' + plan + ' allowance. Check billed egress.');
  return { alerts, month, delta: usable ? delta : null };
}

async function report() {
  const target = process.env.SAMPLE_TARGET;
  const { base, plan } = sampleConfig(target, process.env.PROJECT_REF, process.env.CAPACITY_PLAN);
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error('Missing metrics access');
  const db = JSON.parse(readFileSync('usage-db.json', 'utf8'));
  console.log('### A-06 · ' + target + ' ' + plan);
  console.log('Database size ' + count(db.bytes) + ' bytes. Plan allowance ' + limits[plan].allowance + '.');
  if (target === 'staging') console.log('Retention candidates (read only) · notifications ' + count(db.notifications) +
    ', processed webhook payloads ' + count(db.payloads) + ', job runs ' + count(db.runs) + '.');
  if (db.bytes >= limits[plan].size) process.exitCode = 1;
  const response = await fetch(base + '/analytics/endpoints/metrics', {
    headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('Capacity metrics returned HTTP ' + response.status);
  const now = { ...parseMetrics(await response.text()), bytes: db.bytes, at: Date.now() };
  let old;
  try {
    old = JSON.parse(readFileSync('a06-snapshot.json', 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const result = evaluate(now, old, plan);
  writeFileSync('a06-snapshot.json', JSON.stringify(now));
  console.log('DB network transmit counter ' + now.tx + ' bytes. This is a proxy for traffic, not a billing total.');
  if (result.month === null) {
    console.log('No comparable prior snapshot. A new baseline was recorded.');
    if (old) console.log('::warning::A-06 counter reset or interval outside 12–48 hours.');
  } else {
    console.log('DB network bytes since ' + new Date(old.at).toISOString() + ' · ' + result.delta +
      '. Projected 30-day bytes · ' + result.month + '.');
  }
  for (const alert of result.alerts) console.log('::error::A-06 ' + alert);
  if (result.alerts.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await report();
