export const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const WD = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'], NUM = ['no','one','two','three','four','five','six','seven','eight','nine','ten'];
export const w = (n) => NUM[n] ?? String(n), cap = (t) => t[0].toUpperCase() + t.slice(1);
export const pl = (n, one) => `${n.toLocaleString('en-GB')} ${one}${n === 1 ? '' : 's'}`, avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1), med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
export const clock = (h) => { const m = Math.round(h * 4) * 15, H = Math.floor(m / 60), q = m % 60; return `${(H + 11) % 12 + 1}${q ? ':' + String(q).padStart(2, '0') : ''}${H < 12 ? 'am' : 'pm'}`; };
const AREA = { faith: ['Faith', 'moon'], health: ['Health', 'heart-pulse'], learning: ['Learning', 'book-open'], work: ['Work', 'briefcase'] };

/** Everything the pages say is worked out here, from the member's own rows. A finding with too little behind it is null, and its line or page is left out. */
export function findings(r) {
  const c = r.days.filter((d) => !['out', 'before'].includes(d.status)), on = c.filter((d) => d.status !== 'missed'), miss = c.filter((d) => d.status === 'missed'), perfect = c.filter((d) => d.status === 'perfect');
  let run = 0, best = 0; for (const d of r.days) { if (d.status === 'missed') run = 0; else if (d.status !== 'out' && d.status !== 'before') best = Math.max(best, ++run); }
  const back = miss.filter((d) => c.find((x) => x.d > d.d)?.status !== 'missed' && c.some((x) => x.d > d.d)).length, chances = miss.filter((d) => c.some((x) => x.d > d.d)).length;
  const week = WD.map((n, i) => { const x = c.filter((d) => d.wd === i); return { n, i, days: x.length, v: Math.round(avg(x.map((d) => d.pct))), miss: miss.filter((d) => d.wd === i).length }; });
  const rated = week.filter((x) => x.days >= 3), top = [...rated].sort((a, b) => b.v - a.v)[0], low = [...rated].sort((a, b) => a.v - b.v)[0];
  const half = (ds) => { const t = ds.map((d) => d.acts.filter((a) => a.done).map((a) => a.at).sort((a, b) => a - b)[Math.ceil(d.acts.length / 2) - 1]).filter(Boolean); return t.length >= 3 ? med(t) : null; };
  const rate = (k) => { const a = c.flatMap((d) => d.acts.filter((x) => x.k === k).map((x) => ({ ...x, d: d.d, wd: d.wd }))), n = a.filter((x) => x.done).length; return { n, of: a.length, v: Math.round(n / a.length * 100), list: a }; };
  const goals = r.goals.map((g) => ({ ...g, ...rate(g.id) })).sort((a, b) => b.v - a.v);
  const slip = goals.filter((g) => g.v < 60 || (g.before && g.before[1] - g.v >= 10)).sort((a, b) => (a.v - (a.before?.[1] ?? 100)) - (b.v - (b.before?.[1] ?? 100)))[0] ?? null;
  // The habit that goes with good days: needs 3 days with it and 3 without; a MUST always fails a day, so it says nothing here.
  const share = (ds) => ds.filter((d) => d.status !== 'missed').length;
  const carry = goals.map((g) => { const w1 = c.filter((d) => d.acts.some((a) => a.k === g.id && a.done)), w0 = c.filter((d) => d.acts.some((a) => a.k === g.id && !a.done)); return { g, a: share(w1), of: w1.length, b: share(w0), bof: w0.length }; }).filter((x) => x.of >= 3 && x.bof >= 3).map((x) => ({ ...x, gap: x.a / x.of - x.b / x.bof })).sort((x, y) => y.gap - x.gap)[0];
  const early = (d) => d.acts.some((a) => !a.must && a.done && a.at < 9), e1 = c.filter(early), e0 = c.filter((d) => !early(d));
  const usual = [...r.prayers.map((k) => ({ k, t: k, must: true })), ...r.goals.map((g) => ({ k: g.id, t: g.title }))].map((x) => ({ ...x, at: med(on.flatMap((d) => d.acts.filter((a) => a.k === x.k && a.done).map((a) => a.at))) })).filter((x) => x.at).sort((a, b) => a.at - b.at);
  const areas = Object.keys(AREA).map((a) => { const g = goals.filter((x) => x.area === a), all = [...g, ...(a === 'faith' ? r.prayers.map(rate) : [])]; const n = all.reduce((s, x) => s + x.n, 0), of = all.reduce((s, x) => s + x.of, 0); return { a, v: of ? Math.round(n / of * 100) : null, n, of }; }).filter((x) => x.v !== null).sort((a, b) => b.v - a.v);
  const pages = r.quran.reduce((a, b) => a + b, 0), pace = pages / (c.length || 1);
  let finish = null; if (r.khatmPage && pace > .5) { const dt = new Date(Date.UTC(r.year, r.monthNo, 0)); dt.setUTCDate(dt.getUTCDate() + Math.ceil((604 - r.khatmPage) / pace)); finish = `${dt.getUTCDate()} ${dt.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })}`; }
  return { c, on, miss, perfect, best, back, chances, week, rated, top, low: low && top && low.v < top.v - 5 && low.miss >= 2 && low.miss >= miss.length / 3 ? low : null, good: half(on), hard: half(miss), goals, slip, carry: carry?.gap > .2 ? carry : null, early: e1.length >= 3 && e0.length >= 3 && share(e1) / e1.length - share(e0) / e0.length > .2 ? { a: share(e1), of: e1.length, b: share(e0), bof: e0.length } : null, usual, areas, pages, finish, qdays: r.quran.filter(Boolean).length, sal: r.prayers.map((k) => ({ k, ...rate(k) })), share: Math.round(on.length / (c.length || 1) * 100), mean: Math.round(avg(c.map((d) => d.pct))), heavy: on.length < c.length / 2 };
}

