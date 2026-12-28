# Updates that run while people use the app

A release puts database updates in while members are ticking. Two shapes of update looked fine in every test on a quiet database and broke requests on a busy one (found on 24 December 2026, #830). `node scripts/check-busy-tables.mjs` fails on both, for every update from `20270222700000` on. CI runs it.

## 1. A column that changes type

**What happens.** The app's connections stay open and remember how to run each query. A query that reads the table through a function which returns its rows (`private.tasks_on`) still expects the old type, and fails: `attribute 16 of type record has wrong type`. In a test, 272 of the first 273 requests after the update failed. Changing the table doesn't make those connections look again.

**What to do.** End the update with a change to any schema. Every connection then plans again from its next request on, and nobody is cut off.

```sql
create schema my_update_plan_again;
drop schema my_update_plan_again;
```

It must come after the type changes. Adding a column needs none of this: in the same tests it caused no failure.

## 2. More than one busy table

**What happens.** A tick holds `tasks` and then wants `goals`. If the update holds `goals` and wants `tasks`, each waits for the other until the database cancels one: a member's request, or the update.

**What to do.** Take all the tables together, before anything else in the update. Wait only for the first, for 2 seconds, while holding nothing. Ask for the others with `nowait`, and let go of everything if one is in use. Stop after a minute, with nothing done.

```sql
do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';
begin
  loop
    begin
      perform set_config('lock_timeout', '2s', true);              -- everyone who asks after this waits behind it
      lock table public.tasks in access exclusive mode;
      lock table public.goals in access exclusive mode nowait;     -- one line for each other table
      exit;
    exception when lock_not_available then                         -- lets go of them all
      if clock_timestamp() > v_until then raise exception 'MY-UPDATE: the tables stayed in use too long; run this update again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;
```

- **Why 2 seconds:** everyone who asks for the table after the update waits behind it. With 20 seconds, members waited up to 20 seconds.
- **If it stops:** nothing has changed. Nothing runs it again by itself, so someone has to.
- **One table on its own** needs no block. Neither does a table made in the same update.

## What the check can't see

- **Data.** An update that changes many rows holds them until it ends. Test it with people using the app.
- **Tables it doesn't know.** The list of busy tables is at the top of the script. Add a new one when members start to use it all day.
- **A backup.** It holds every table until it ends, so none may be running when the updates start (`docs/runbooks/night-order.md`).
