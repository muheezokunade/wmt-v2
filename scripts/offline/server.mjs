// A made-up Supabase for the trial. Sample member and group only.
export const user = { id: '00000000-0000-4000-8000-0000000fa502', email: 'sample@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
export const space = { id: '00000000-0000-4000-8000-0000000fa501', name: 'Sample group', slug: 'sample', status: 'active' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const session = (secs) => { const exp = Math.floor(Date.now() / 1000) + secs; return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, aud: 'authenticated', role: 'authenticated', exp })}.x`, refresh_token: 'r' + Math.random(), expires_at: exp, expires_in: secs, token_type: 'bearer', user }; };
export function makeServer(today = new Date(Date.now() + 3600e3).toISOString().slice(0, 10), clock = Date.now) {
  const rich = clock !== Date.now;
  const srv = { mode: 'up', refresh: 'ok', asked: [], done: new Set(), ticks: [] };
  const day = () => ({ day: today, now: new Date(clock()).toISOString(), lock_at: `${today}T22:00:00Z`, time_zone: 'Africa/Lagos', standard_pct: 80,
    tasks: rich ? RICH.map(([id, title, anchor, at_time, done, must]) => ({ id, title, anchor, at_time, must: !!must, goal_id: 'g', pillar: 'faith', done })) : ['Read a page', 'Walk 6,000 steps', 'Call my parents'].map((title, i) => ({ id: `t${i}`, title, anchor: 'evening', at_time: null, must: false, goal_id: 'g', pillar: 'health', done: srv.done.has(`t${i}`) })),
    result: null, yesterday: null, stats: { coins: 3, xp: 120, streak: 4, best_streak: 9 }, week: { on_track: 1, closed: 1 }, family: { id: 'f', name: 'Ihsan', members: [...(rich ? [['u1', 'Abdullah', 90, true], ['u2', 'Halimah', 100], ['u3', 'Yusuf', 40]].map(([user_id, first_name, pct, buddy]) => ({ user_id, first_name, me: false, buddy: !!buddy, pct })) : []), { user_id: user.id, first_name: 'Sample', me: true, buddy: false, pct: 0 }] }, has_goals: true, plan_month: null });
  const profile = { id: user.id, first_name: 'Sample', gender: 'brother', time_zone: 'Africa/Lagos', prayer_city: null, prayer_country: null, prayer_method: 3, deletion_requested_at: null, created_at: '2026-01-01T09:00:00Z' };
  const onboarding = { step: 6, focus: [], blockers: [], completed_at: '2026-01-04T08:00:00Z' };
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  srv.handle = async (route) => {
    const r = route.request(); const u = new URL(r.url()); const name = u.pathname.replace('/rest/v1/', '');
    if (srv.mode === 'down') return route.abort('internetdisconnected');
    if (srv.mode === 'hang') return new Promise((res) => setTimeout(() => route.abort('timedout').catch(() => {}).then(res), 60000));
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    srv.asked.push(name);
    if (u.pathname.startsWith('/auth/v1/token')) return srv.refresh === 'ok' ? route.fulfill({ status: 200, headers, json: session(3600) }) : route.fulfill({ status: 400, headers, json: { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' } });
    if (u.pathname.startsWith('/auth/v1/')) return route.fulfill({ status: 200, headers, json: user });
    if (name === 'rpc/set_task_done') { const b = r.postDataJSON(); srv.ticks.push(b); srv.done[b.p_done ? 'add' : 'delete'](b.p_task); return route.fulfill({ status: 200, headers, json: {} }); }
    const v = { 'rpc/today_start': { spaces: [{ ...space, role: 'member' }], space_id: space.id, profile, location: null, unread: 0, onboarding, day: day(), must_rule: false, belt: { belt: 'white', unseen: null }, overdue: [], targets: {} },
      memberships: [{ role: 'member', space }], profiles: profile, onboarding, 'rpc/my_day': day(), 'rpc/my_belt': { belt: 'white', unseen: null }, 'rpc/family_space': null };
    return route.fulfill({ status: 200, headers, json: name in v ? v[name] : (r.headers().accept?.includes('object+json') ? null : []) });
  };
  return srv;
}

const RICH = [['t0', 'Pray Fajr on time', 'at_time', '05:20', true, true], ['t1', 'Read 2 pages of Qur\u2019an', 'after_fajr', null, true], ['t2', 'Morning adhkar', 'at_time', '06:00', true], ['t3', '90-minute deep work', 'at_time', '09:00', false, true], ['t4', 'Drink 2 litres of water', 'any_time', null, false], ['t5', 'Walk 6,000 steps', 'at_time', '17:00', false], ['t6', 'Evening muhasabah', 'evening', null, false]];
