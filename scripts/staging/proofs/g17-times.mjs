// G-17: today's five prayer times from Aladhan for a city, on the member's own clock, to compare
// with the Today arc. Only the city, country and method are sent (as the app sends them).
//   node g17-times.mjs <city> <country> <method> <member time zone>
const [city, country, method = '3', tz = 'Africa/Lagos'] = process.argv.slice(2);
if (!city || !country) throw new Error('Pass city, country, method and the member time zone');
const now = new Date();
const day = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' }).format(now).replaceAll('/', '-');
const url = `https://api.aladhan.com/v1/timingsByCity/${day}?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&method=${method}&iso8601=true`;
const res = await fetch(url);
if (!res.ok) throw new Error(`Aladhan answered HTTP ${res.status}`);
const { data } = await res.json();
// With iso8601=true Aladhan gives each time with its offset (2026-12-12T06:01:00+00:00); a plain
// "06:01 (GMT)" can only be shown on the city's clock.
const clock = (value, zone) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? (zone === data.meta.timezone ? String(value).slice(0, 5) : '?')
    : d.toLocaleTimeString('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' });
};
const rows = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'].map((p) => [p, clock(data.timings[p], data.meta.timezone), clock(data.timings[p], tz)]);
console.log(`${city} today (${day}), method ${method}. In ${city} / on the member's clock (${tz}):`);
for (const [p, local, theirs] of rows) console.log(`  ${p.padEnd(8)} ${local} / ${theirs}`);
console.log(rows.map(([p, , theirs]) => `${p} ${theirs}`).join(' · '));
