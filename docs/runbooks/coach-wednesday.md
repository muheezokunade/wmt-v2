# The night of Wednesday 30 December: the coach for three more people

One page for the night, on Thursday 31 December from 00:30 Lagos. The Reviewer presses the buttons in steps 1 to 4, with Muheez's yes. In steps 5 and 6 Muheez pastes the scripts, because only Muheez can open the private SQL editor. No names or emails here, on the board, or in any log. Steps 4 to 6 and every way back were tried on 27 December with five made-up people, on a copy of Wednesday's release. Steps 1 to 3 are the usual release, but the coach's Worker is started by hand. The page was read again on 30 December against the release itself, and the scripts tried again.

## Before
- [ ] Muheez has said yes to the three people. The privacy check is done before step 5.
- [ ] `coach-open-again.sql` and "This answer isn't right" (#938) are on `main`, and all checks are green.
- [ ] What's left to spend: **Go live** → `oneoff` → `coach-spend.private.sql` (its answer is encrypted to the Reviewer). One pot for all four people together, with no new money.
- [ ] The Reviewer has written the three emails into the first script, in the private chat with Muheez.

## Emergency stop, at any time
**Go live** → `oneoff` → `coach-close.sql`. It closes the coach for everyone at once: no more calls, and nothing about it on any screen. Nobody's chats or goals change. `coach-open-again.sql` opens it again. Right is `calls_on f`, `flag_on f` after the stop, and `calls_on t`, `flag_on t` after it opens, with the same number of people.

**When a Go live script refuses,** the log says only `Database error P0001 at` the script's name and line, and `The command stopped (exit 3)`. It changed nothing. The Reviewer reads the reason in the encrypted part.

## The night
| | Do | Check | The way back |
| --- | --- | --- | --- |
| 1 | **Backups** → `backup`, `production` | Green, tonight's time | Nothing to undo |
| 2 | Merge the release (#1035). Then **Database migrations**, `production` | Green. The merge starts a release of its own, which waits for the checks. If the updates aren't in by then it stops red, with "Production is missing migrations this release needs". That's right: this step starts another when it ends. The coach still works for the owner, with no new button | None needed: its switch is off, so nobody sees a change |
| 3 | The app's release, which follows by itself. When it's green, start the coach's Worker **by hand**: Actions → **Workers**, from `main`, target `production`, only `coach`, commit empty | Both green. **The release doesn't start this Worker, and doesn't say that it's behind.** Its run ends with "The coach is at", after its health said `service_key`, `model` and `version` are true. The old Worker's health says the same, so also ask it, before and after: `POST /v1/report` with `{}` and no sign-in answers 404 from the old one and 400 from the new. A warning that the `payments` and `watchdog` Workers run older code is harmless tonight: only a test file differs. Don't go on before the new one is live: until then "This answer isn't right" says "That didn't go through", and a message over 600 characters gets "The coach couldn't answer that", with the words kept | **Go live** → `oneoff` → `coach-close.sql` closes the coach for everyone at once. Nothing else in WMT changes |
| 4 | **Go live** → `oneoff` → `coach-report-on.sql` | It prints `coach_report_on t`, `coach_on t` and `audit_lines` (1 the first time). The owner closes the app and opens it again, opens the coach, and sees "This answer isn't right" under an answer | `coach-report-off.sql`. Read what's in Admin → Problems first |
| 5 | The privacy check is done. **Muheez** pastes the first script, already filled in, into Supabase → SQL Editor, and taps Run. **Then deletes it there** (below) | It prints **4** people, **35** places, and `t` twice: the calls and the coach are on. `f` means the coach is stopped: run `coach-open-again.sql`. An error means it changed nothing. It refuses before step 2, but it can't see the Worker: run it only after step 3. "2 of 3 were found": one email is misspelt, is there twice, is the owner's own, or belongs to somebody who has left or never said they're an adult. Run twice, it says four are on the list already | **Muheez** pastes the second script, filled in the same way, once for each person, and deletes it too |
| 6 | **Muheez** tells the three. The offer is on **Goals**, once they close the app and open it again | Each sees "Plan with me", ticks two boxes, and starts | As step 5 |

**Don't run `coach-open-owner.sql` again.** With more than one person on the list it stops and changes nothing. After `coach-close.sql`, use `coach-open-again.sql`: it opens the coach for the people already on the list, and adds nobody. If anyone was taken off, the owner too, use the third script to put them back. The first script can't.

## The next morning
- [ ] `coach-spend.private.sql` again. $2.50 or less left: tell Muheez that day.
- [ ] `coach-day.private.sql`, the same way: how many messages had no answer, what they cost, goals saved and reports by reason. Its last line says `look` or `fine`. Every morning until 6 January.
- [ ] Admin → Problems → Coach answers, on the owner's account.

## What the three can expect
- **Stop** (You → Settings) deletes their chats and what they reported at once. Goals they saved stay. They're still on the list, so they may agree again.
- **Taken off the list:** it works at once, also in the middle of a chat. They read "The coach is closed for now", with the WhatsApp and Call links. Their goals stay. Their chats stay until they tap Stop, or for 30 days. Put back on the list with the third script, they carry on without agreeing again. It prints `people_on_the_list` (one more than before, never over 4), `places` 35, and `t` for `calls_on` and `flag_on`. `f` means the coach is stopped. Delete the query afterwards, like the other two.
- **The pot is used up:** all four read "The coach is resting". Words of distress on our own list still get our screen.

## The three scripts
The Reviewer fills them in, in the private chat. Muheez pastes them. An email with an apostrophe in it: type the apostrophe twice. Never put one with an email in it in the repo, on the board or in a workflow.

**Delete the query afterwards.** The editor may save what's typed. In the list on the left, under **PRIVATE**, right-click the query → **Delete query**, and confirm. Then close its tab, and look that it's gone from the list.

Add the three:
```sql
-- THE COACH: add three people. For the private SQL editor only: delete it there afterwards, and never put it in the repo.
-- It changes nothing and says why, unless Wednesday's database update is in, the list holds exactly the owner, there are places for all four, and all three
-- are active members of WMT who said they're adults. So a second run changes nothing. Prints counts only.
begin;
do $$
declare
  v_emails text[] := array['FIRST', 'SECOND', 'THIRD'];
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_owners uuid[];
  v_list uuid[];
  v_ids uuid[];
  v_places int := (select max_members from private.coach_settings for update);
  v_others int;
begin
  if to_regclass('public.coach_reports') is null then raise exception 'Nothing was changed: Wednesday''s database update is not in yet'; end if;
  select array_agg(user_id) into v_owners from public.memberships where space_id = v_space and role = 'owner' and status = 'active';
  select array_agg(user_id) into v_list from private.coach_people;
  if coalesce(cardinality(v_list), 0) = 4 then raise exception 'Nothing was changed: four people are on the list already'; end if;
  if v_list is distinct from v_owners or cardinality(v_owners) <> 1 then
    raise exception 'Nothing was changed: the list should hold the owner alone, and holds % people', coalesce(cardinality(v_list), 0);
  end if;
  select array_agg(distinct u.id) into v_ids
    from auth.users u
    join public.memberships m on m.user_id = u.id and m.space_id = v_space and m.status = 'active'
    join public.profiles p on p.id = u.id and p.adult_confirmed_at is not null
   where lower(u.email) = any (select lower(btrim(e)) from unnest(v_emails) e) and u.id <> v_owners[1];
  if coalesce(cardinality(v_ids), 0) <> 3 then
    raise exception 'Nothing was changed: % of 3 were found as active adult members', coalesce(cardinality(v_ids), 0);
  end if;
  -- A place is taken by agreeing. Anyone else who has agreed and not stopped keeps theirs.
  select count(distinct user_id) into v_others from public.coach_consents where stopped_at is null and user_id <> all (v_ids || v_owners);
  if v_others + 4 > v_places then
    raise exception 'Nothing was changed: there are % places, % of them taken by others, and four are needed', v_places, v_others;
  end if;
  insert into private.coach_people (user_id) select unnest(v_ids);
end $$;
commit;
select (select count(*) from private.coach_people) as people_on_the_list, max_members as places, calls_on,
       public.feature_enabled('coach', (select id from public.spaces where slug = 'wmt')) as flag_on from private.coach_settings;
```
Take one person off (it deletes one line of the list, so the editor may ask you to confirm):
```sql
-- THE COACH: take one person off the list. It works at once, also in a chat that's open. Nothing of theirs is deleted.
begin;
do $$
declare n int;
begin
  delete from private.coach_people where user_id = (select id from auth.users where lower(email) = lower(btrim('THEIR EMAIL')));
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Nothing was changed: that person isn''t on the list'; end if;
end $$;
commit;
select count(*) as people_on_the_list from private.coach_people;
```
Put one person back, or the owner:
```sql
-- THE COACH: put one person back on the list, or the owner. For the private SQL editor only: delete it there afterwards.
-- It changes nothing and says why, unless they're an active member of WMT who said they're an adult, aren't on the list, and
-- there are fewer than four on it. It doesn't open a coach that is closed. Prints counts only.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_user uuid;
  v_places int := (select max_members from private.coach_settings for update);
begin
  select u.id into v_user from auth.users u
    join public.memberships m on m.user_id = u.id and m.space_id = v_space and m.status = 'active'
    join public.profiles p on p.id = u.id and p.adult_confirmed_at is not null
   where lower(u.email) = lower(btrim('THEIR EMAIL'));
  if v_user is null then raise exception 'Nothing was changed: no active adult member has that email'; end if;
  if exists (select 1 from private.coach_people where user_id = v_user) then raise exception 'Nothing was changed: that person is on the list already'; end if;
  if (select count(*) from private.coach_people) >= 4 then raise exception 'Nothing was changed: four people are on the list already'; end if;
  if (select count(distinct user_id) from public.coach_consents where stopped_at is null and user_id <> v_user) >= v_places then
    raise exception 'Nothing was changed: all % places are taken', v_places;
  end if;
  insert into private.coach_people (user_id) values (v_user);
end $$;
commit;
select (select count(*) from private.coach_people) as people_on_the_list, max_members as places, calls_on,
       public.feature_enabled('coach', (select id from public.spaces where slug = 'wmt')) as flag_on from private.coach_settings;
```
