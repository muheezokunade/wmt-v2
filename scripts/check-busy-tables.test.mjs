// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { busyTableProblems, FIRST_CHECKED } from './check-busy-tables.mjs';

const folder = fileURLToPath(new URL('../supabase/migrations/', import.meta.url));
const migration = (start) => readFileSync(folder + readdirSync(folder).find((name) => name.startsWith(start)), 'utf8');
const TOGETHER = `do $$ begin loop begin
  perform set_config('lock_timeout', '2s', true);
  lock table public.tasks in access exclusive mode;
  lock table public.goals in access exclusive mode nowait;
  exit; exception when lock_not_available then perform pg_sleep(0.1); end; end loop; end $$;`;

describe('an update that changes tables members are using', () => {
  it('a column that changes type needs every connection to plan again', () => {
    const sql = 'alter table public.tasks alter column amount type integer;';
    expect(busyTableProblems(sql)).toEqual([expect.stringMatching(/type of a column.*tasks/)]);
    expect(busyTableProblems(`${sql}\ncreate schema x_plan_again;\ndrop schema x_plan_again;`)).toEqual([]);
    expect(busyTableProblems(`create schema x_plan_again;\ndrop schema x_plan_again;\n${sql}`)).toHaveLength(1); // Too early to help.
    expect(busyTableProblems('alter table public.tasks alter amount set data type bigint;')).toHaveLength(1);
  });

  it('two busy tables are taken together, or not at all', () => {
    const sql = 'alter table public.goals add column a int;\ncreate policy p on public.tasks for select using (true);';
    expect(busyTableProblems(sql)).toEqual([expect.stringMatching(/goals, tasks/)]);
    expect(busyTableProblems(TOGETHER + sql)).toEqual([]);
    expect(busyTableProblems(sql + TOGETHER)).toHaveLength(1); // Taken too late.
    expect(busyTableProblems(TOGETHER.replace(' nowait', '') + sql)).toHaveLength(1); // Holds one while it waits for the other.
    expect(busyTableProblems(TOGETHER.replace("'2s'", "'20s'") + sql)).toHaveLength(1); // Everyone behind it waits as long.
    expect(busyTableProblems(`${TOGETHER}${sql}\ndrop trigger t on public.day_results;`)).toEqual([expect.stringMatching(/day_results/)]);
  });

  it('counts triggers and indexes, but not what a new table points at', () => {
    expect(busyTableProblems('create trigger t after insert on public.payments for each row execute function f();\ncreate index i on public.subscriptions (id);')).toHaveLength(1);
    expect(busyTableProblems('create table public.new_one (a uuid references public.profiles (id), b uuid references public.spaces);')).toEqual([]);
  });

  it('leaves alone one table, a table made in the same update, a function\'s own words and comments', () => {
    expect(busyTableProblems('alter table public.tasks add column a int;\nalter table public.tasks add column b int;')).toEqual([]);
    expect(busyTableProblems('create table public.new_one (id int);\nalter table public.new_one add column a int;\nalter table public.tasks add column b int;')).toEqual([]);
    expect(busyTableProblems('create function f() returns void language plpgsql as $f$ begin alter table public.tasks add a int; alter table public.goals add a int; end $f$;')).toEqual([]);
    expect(busyTableProblems('-- alter table public.tasks\n/* alter table public.goals */ alter table public.tasks add a int;')).toEqual([]);
  });

  it('would have caught the two found on 24 December, and passes them as they are now', () => {
    expect(busyTableProblems(migration('20270222470000'))).toHaveLength(1); // Never refused anyone at our load, so it stayed as it was.
    for (const start of ['20270222630000', '20270222690000']) {
      const now = migration(start);
      expect(busyTableProblems(now)).toEqual([]);
      const before = now.replace(/do \$\$\ndeclare\n {2}v_before text[\s\S]*?end \$\$;/, '').replace(/create schema \w+;\ndrop schema \w+;/, '');
      expect(before).not.toBe(now);
      expect(busyTableProblems(before)).toHaveLength(start === '20270222690000' ? 2 : 1);
    }
  });

  it('starts after the updates that were ready before it', () => {
    expect(FIRST_CHECKED > '20270222690000').toBe(true);
  });
});
