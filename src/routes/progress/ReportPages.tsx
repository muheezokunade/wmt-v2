// MY-PROGRESS: the six pages, from the approved drawing (docs/design/my-progress). Every sentence comes from findings.ts and the
// member's own rows; a line with too little behind it is left out (rule 3), page 5 waits for a second month (rule 10), a hard
// month leads with the days that counted (rule 4), and nothing anywhere says anything about excused days (rule 2).
import logo from '../../assets/brand/wmt-mark-coloured.svg';
import { cap, clock, findings, monthWords, plural, spansApart, apartIndex, words, type Findings, type GoalFinding } from '../../lib/myProgress/findings';
import type { MyProgressRows } from '../../lib/myProgress/types';
import s from './MyProgress.module.css';

type Words = ReturnType<typeof monthWords>;
type Ctx = { r: MyProgressRows; f: Findings; m: Words; total: number; standard?: number | null };

function Foot({ m, n, total }: { m: Words; n: number; total: number }) {
  return <footer className={s.foot}>
    <img src={logo} alt="" width={22} height={22} />
    <span>{m.month} {m.year}</span>
    <span>{n} of {total}</span>
  </footer>;
}

function Cover({ r, f, m }: Ctx) {
  const counted = f.on.length, of = f.c.length, more = r.prev_counted == null ? null : counted - r.prev_counted;
  const a = Math.PI * (1 - (of ? counted / of : 0)), ex = 170 + 142 * Math.cos(a), ey = 168 - 142 * Math.sin(a);
  const line = !r.first_month && !f.heavy && more != null && more > 0
    ? `${plural(more, 'day')} more than ${m.prev}. Maa\u00a0shaa\u00a0Allaah.` : `${plural(counted, 'day')} you showed up for.`;
  return <section className={`${s.page} ${s.cover}`} aria-labelledby="mp-1">
    <img className={s.logo} src={logo} alt="WMT" width={56} height={56} />
    <p className={s.kick}>My progress</p>
    <h2 id="mp-1" className={s.title}>{r.name ? `${r.name}, this was your ${m.month}` : `This was your ${m.month}`}</h2>
    <div className={s.dial}>
      <svg viewBox="0 0 340 190" aria-hidden="true">
        <path d="M28 168A142 142 0 0 1 312 168" className={s.dialTrack} />
        {counted > 0 && <path d={`M28 168A142 142 0 0 1 ${ex} ${ey}`} className={s.dialDone} />}
        <circle cx={ex} cy={ey} r={9} className={s.dialDot} />
      </svg>
      <p className={s.dialText}><strong>{counted}</strong><span>of {plural(of, 'day')} counted</span></p>
    </div>
    <p className={s.more}>{line}</p>
  </section>;
}

function Calendar({ r, f, m, total }: Ctx) {
  const byDay = new Map(r.days.map((d) => [d.d, d]));
  const label = { perfect: 'perfect', met: 'counted', missed: 'missed', out: 'day off', before: 'before you joined' } as const;
  const out = r.days.filter((d) => d.status === 'out').length;
  const key: Array<[string, string, number]> = [
    ['perfect', 'Perfect', f.perfect.length], ['met', 'Counted', f.on.length - f.perfect.length], ['missed', 'Missed', f.miss.length], ['out', 'Day off', out],
  ];
  return <section className={s.page} aria-labelledby="mp-2">
    <h2 id="mp-2" className={s.heading}>{f.perfect.length ? `You had ${plural(f.perfect.length, 'perfect day')}` : `${m.month}, day by day`}</h2>
    <p className={s.lead}>On a perfect day you did every action. A day counts when you do 80% of them, and every MUST.</p>
    <div className={s.card}>
      <div className={s.cal} role="table" aria-label={`${m.month} ${m.year}`}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <i key={i} aria-hidden="true">{x}</i>)}
        {Array.from({ length: m.firstWd }, (_, i) => <b key={'gap' + i} aria-hidden="true" />)}
        {Array.from({ length: m.length }, (_, i) => {
          const day = byDay.get(i + 1);
          // Days before they joined look like days still to come: they were never theirs to count (rule 5).
          const kind = day && day.status !== 'before' ? day.status : 'later';
          return <b key={i} className={s[kind]} aria-label={day ? `${i + 1} ${m.month}, ${label[day.status]}` : undefined}>
            {i + 1}{day?.status === 'perfect' && <Star />}
          </b>;
        })}
      </div>
      <div className={s.key}>
        {key.filter(([c, , n]) => n > 0 || c !== 'out').map(([c, w, n]) => <span key={c}><b className={s[c]}>{c === 'perfect' && <Star />}</b>{w} <em>{n}</em></span>)}
      </div>
    </div>
    <div className={s.tiles}>
      <div><strong>{f.best}</strong><span>Longest run in {m.month}</span></div>
      <div><strong>{f.mean}%</strong><span>of your actions done on an average day</span></div>
    </div>
    <Foot m={m} n={2} total={total} />
  </section>;
}

const Star = () => <svg className={s.star} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" /></svg>;

function Week({ f, m, total }: Ctx) {
  const { low, top } = f;
  const heading = low ? `${low.n}s are your hardest day` : top ? `${top.n}s are your strongest day` : 'Your days of the week';
  const lead = low ? `${cap(words(low.miss))} of your ${words(f.miss.length)} missed days ${low.miss === 1 ? 'was a' : 'were'} ${low.n}${low.miss === 1 ? '' : 's'}.${top ? ` ${top.n}s are your strongest.` : ''}`
    : top ? 'The day of the week when you did the most of your actions.' : null;
  const H = 176, shown = f.week.filter((w) => w.days > 0);
  const lane = (label: string, h: number, warm: boolean) => {
    const at = Math.max(0, Math.min(100, (h - 5) / 18 * 100));
    return <div className={s.lane}>
      <p>{label}</p><strong>{clock(h)}</strong>
      <div className={s.track}><u style={{ width: at + '%' }} className={warm ? s.warm : undefined} /><i style={{ left: at + '%' }} className={warm ? s.warm : undefined} /></div>
    </div>;
  };
  return <section className={s.page} aria-labelledby="mp-3">
    <h2 id="mp-3" className={s.heading}>{heading}</h2>
    {lead && <p className={s.lead}>{lead}</p>}
    {shown.length > 0 && <div className={s.card}>
      <h3 className={s.cardTitle}>Actions done, by day of the week</h3>
      <svg viewBox="0 0 400 222" className={s.chart} role="img" aria-label={shown.map((w) => `${w.n} ${w.v}%`).join(', ')}>
        {f.week.map((w, i) => {
          if (!w.days) return null;
          const x = 12 + i * 50, h = w.v / 100 * H, y = 20 + H - h, hot = w === low, best = w === top;
          return <g key={w.n}>
            <path d={`M${x} ${20 + H}V${y + 6}Q${x} ${y} ${x + 6} ${y}H${x + 28}Q${x + 34} ${y} ${x + 34} ${y + 6}V${20 + H}Z`} className={hot ? s.barLow : best ? s.barTop : s.bar} />
            {(hot || best) && <text x={x + 17} y={hot ? y + 20 : y - 7} className={hot ? s.valueIn : s.value}>{w.v}%</text>}
            <text x={x + 17} y={216} className={hot || best ? s.axisOn : s.axis}>{w.n.slice(0, 3)}</text>
          </g>;
        })}
        <path d={`M8 ${20 + H * .2}H350`} className={s.goalLine} />
        <text x={396} y={20 + H * .2 + 4} className={s.axisEnd}>80%</text>
      </svg>
    </div>}
    {(f.good != null || f.hard != null) && <div className={s.card}>
      <h3 className={s.cardTitle}>When you were halfway through your day</h3>
      {f.good != null && lane('Days that counted', f.good, false)}
      {f.hard != null && lane('Days you missed', f.hard, true)}
      <div className={s.scale}><span>5am</span><span>11pm</span></div>
      {f.good != null && f.hard != null && f.good < f.hard - 1 && <p className={s.note}>Your days go better when you start earlier.</p>}
    </div>}
    <Foot m={m} n={3} total={total} />
  </section>;
}

function GoalRow({ g, slip, compare }: { g: GoalFinding; slip: boolean; compare: boolean }) {
  const last = g.before[1], d = last == null ? null : g.v - last;
  return <div className={s.goal}>
    {/* Two lines for every goal, long or short: the name, then the count and the change (Reviewer, #830 15:29). */}
    <p className={s.goalTitle}>{g.title}</p>
    <p className={s.goalMeta}><small>{g.n} of {g.of}</small>
      {compare && d != null && <span className={d < 0 ? s.down : s.up}>{d < 0 ? 'Down' : 'Up'} from {last}%</span>}</p>
    <div className={s.meter} role="img" aria-label={`${g.v}%`}><u style={{ width: g.v + '%' }} className={slip ? s.warm : undefined} /></div>
  </div>;
}

function Goals({ r, f, m, total }: Ctx) {
  // PRAYERS-APART (Reviewer, #830 28 Dec 02:18): a goal is compared with itself across the start date too; the date changes
  // what makes a day count, not what an action is. goals.before stays filled (#977).
  const best = f.goals[0], slip = f.slip, compare = !r.first_month;
  const twoDown = slip && slip.before[0] != null && slip.before[1] != null && slip.v < slip.before[1] && slip.before[1] < slip.before[0];
  return <section className={s.page} aria-labelledby="mp-4">
    <h2 id="mp-4" className={s.heading}>{best ? `Your strongest goal: ${best.title.charAt(0).toLowerCase() + best.title.slice(1)}` : 'Your actions this month'}</h2>
    {best && <p className={s.lead}>{slip ? (twoDown ? `${slip.title} has gone down two months in a row, so it needs a smaller step or a better day.`
      : `${slip.title} was done ${slip.n} of ${slip.of} times, so it needs a smaller step or a better day.`) : 'Every goal held or grew this month.'}</p>}
    {f.sal.length > 0 && <div className={`${s.card} ${s.sal}`}>
      <h3 className={s.cardTitle}>Salah</h3>
      <div>{f.sal.map((p) => <div key={p.k}><strong>{p.n}</strong><span>{p.k}</span></div>)}</div>
      <small>Out of {plural(f.c.length, 'day')}</small>
    </div>}
    {f.goals.length > 0 && <div className={s.card}>
      <h3 className={s.cardTitle}>{compare ? `Your goals, compared with ${m.prev}` : 'Your goals'}</h3>
      {f.goals.map((g) => <GoalRow key={g.id} g={g} slip={g === slip} compare={compare} />)}
    </div>}
    <Foot m={m} n={4} total={total} />
  </section>;
}

const BELT: Record<string, string> = { White: '#ffffff', Yellow: '#e3b929', Green: '#3e7d3a', Blue: '#2c64a0', Brown: '#7a4a2b', Black: '#171a20' };

function Since({ r, f, m, total, standard }: Ctx) {
  const months: Array<[string, number]> = [...r.months.map(([iso, v]): [string, number] => [m.short(iso), v]), [m.short(r.month), f.share]];
  const n = months.length, lx = (i: number) => 26 + i * (310 / Math.max(1, n - 1)), ly = (v: number) => 150 - (Math.max(40, v) - 40) / 60 * 130;
  const first = months[0]![1];
  // PRAYERS-APART (Reviewer, #830 28 Dec 00:59 and 02:18): with months from both sides of the start date, no month is set
  // against another (no "a long way", no first-against-now), the line breaks between them, and one line under the chart
  // says what a day needs now, with the group's own standard.
  const spans = spansApart(r), grew = !spans && f.share > first;
  const cut = spans ? apartIndex(r) : 0;
  const parts = (cut > 0 ? [[0, cut], [cut, n]] as const : [[0, n]] as const).filter(([a, b]) => b - a > 1);
  const line = (a: number, b: number) => months.slice(a, b).map(([, v], i) => `${lx(a + i)} ${ly(v)}`).join('L');
  const since = r.apart_from ? new Date(r.apart_from + 'T00:00:00Z').toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' }) : '';
  return <section className={s.page} aria-labelledby="mp-5">
    <h2 id="mp-5" className={s.heading}>{grew ? `A long way since ${m.joined}` : `Every month since ${m.joined}`}</h2>
    <p className={s.lead}>{spans ? `This month, ${f.share}% of your days counted.` : `In your first month, ${first}% of your days counted. This month it was ${f.share}%.`}</p>
    <div className={s.card}>
      <h3 className={s.cardTitle}>Days that counted, month by month</h3>
      <svg viewBox="0 0 400 186" className={s.chart} role="img" aria-label={months.map(([l, v]) => `${l} ${v}%`).join(', ')}>
        {[40, 60, 80, 100].map((v) => <g key={v}><path d={`M20 ${ly(v)}H350`} className={s.grid} /><text x={396} y={ly(v) + 4} className={s.axisEnd}>{v}%</text></g>)}
        {parts.map(([a, b]) => <g key={a}>
          <path d={`M${line(a, b)}L${lx(b - 1)} 150L${lx(a)} 150Z`} className={s.area} />
          <path d={`M${line(a, b)}`} className={s.line} />
        </g>)}
        {months.map(([l, v], i) => <g key={i}>
          <circle cx={lx(i)} cy={ly(v)} r={i === n - 1 ? 6.5 : 4.5} className={i === n - 1 ? s.pointNow : s.point} />
          <text x={lx(i)} y={176} className={i === n - 1 ? s.axisOn : s.axis}>{l}</text>
        </g>)}
        <text x={lx(0)} y={ly(first) - 12} className={s.value}>{first}%</text>
        <text x={lx(n - 1)} y={ly(f.share) - 13} className={s.value}>{f.share}%</text>
      </svg>
      {spans && standard != null && <p className={s.note}>Since {since}, a day counts with all five prayers and {standard}% of your own actions.</p>}
    </div>
    <div className={`${s.tiles} ${r.since.pages ? s.three : ''}`}>
      <div><strong>{r.since.counted}</strong><span>{r.since.counted === 1 ? 'day' : 'days'} counted since {m.joined}</span></div>
      {r.since.pages > 0 && <div><strong>{r.since.pages}</strong><span>pages of Qur’an</span></div>}
      <div><strong>{r.since.best}</strong><span>Your longest streak</span></div>
    </div>
    {r.belts.length > 0 && <div className={`${s.card} ${s.belts}`}>
      <h3 className={s.cardTitle}>Your belts</h3>
      <div>{r.belts.map(([b, iso]) => <div key={b}>
        <svg viewBox="0 0 44 18" aria-hidden="true"><rect x="0" y="5" width="44" height="9" rx="4.5" fill={BELT[b] ?? '#888'} /><rect x="17" y="2" width="10" height="15" rx="3" fill={BELT[b] ?? '#888'} /><path d="M17 5v9M27 5v9" stroke="rgba(28,36,51,.35)" strokeWidth="1.4" /></svg>
        <strong>{b}</strong><span>{m.long(iso)}</span>
      </div>)}</div>
    </div>}
    <Foot m={m} n={5} total={total} />
  </section>;
}

/** Page 6's idea: one of these fixed sentences, chosen by what the month shows (rule 8: no AI writes any of it). */
export function oneIdea(f: Findings, m: Words): string | null {
  if (f.carry) return `On the days you did “${f.carry.g.title}”, ${f.carry.a} of ${f.carry.of} counted. Keep it in your day in ${m.next}.`;
  if (f.early) return `Your days go better when you start early: ${f.early.a} of ${f.early.of} days that had an action done before 9am counted.`;
  if (f.low) return `${f.low.n}s are your hardest day. Try moving one ${f.low.n} action to the evening before.`;
  return null;
}

function Carry({ r, f, m, total }: Ctx) {
  const idea = oneIdea(f, m), slip = f.slip, review = r.review;
  return <section className={`${s.page} ${s.last}`} aria-labelledby="mp-6">
    <h2 id="mp-6" className={s.heading}>One thing to carry into {m.next}</h2>
    {idea && <div className={`${s.card} ${s.soft}`}><h3 className={s.cardTitle}>One idea</h3><p className={s.big}>{idea}</p></div>}
    {(review?.worked || review?.change) && <div className={s.card}>
      {review.worked && <><h3 className={s.cardTitle}>What worked, in your words</h3><p className={s.quote}>{review.worked}</p></>}
      {review.change && <><h3 className={`${s.cardTitle} ${review.worked ? s.second : ''}`}>What you said you’d change</h3><p className={s.quote}>{review.change}</p></>}
    </div>}
    {(slip || f.low) && <div className={`${s.card} ${s.dark}`}>
      <h3 className={s.cardTitle}>{m.next}’s one focus</h3>
      <strong>{slip ? slip.title : `${f.low!.n}s`}</strong>
      <p>{slip ? `${slip.n} of ${slip.of} this month. Aim for ${Math.min(slip.of, slip.n + 2)} in ${m.next}, in\u00a0shaa\u00a0Allaah.` : 'Keep going, in\u00a0shaa\u00a0Allaah.'}</p>
    </div>}
    <p className={s.private}>Only you can see this report, unless you share it.</p>
    <Foot m={m} n={total} total={total} />
  </section>;
}

/** standard: the group's daily standard (space_settings), for the line under the history; left out until it's known. */
export function ReportPages({ rows, standard = null }: { rows: MyProgressRows; standard?: number | null }) {
  const f = findings(rows), m = monthWords(rows);
  const since = !rows.first_month && rows.months.length > 0;
  const total = since ? 6 : 5;
  const ctx = { r: rows, f, m, total, standard };
  return <div className={s.pages}>
    <Cover {...ctx} />
    <Calendar {...ctx} />
    <Week {...ctx} />
    <Goals {...ctx} />
    {since && <Since {...ctx} />}
    <Carry {...ctx} />
  </div>;
}
