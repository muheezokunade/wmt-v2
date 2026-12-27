# Wednesday 30 December: the coach for three more people

One page for the night. The Reviewer presses every button, with Muheez's yes. No names or emails here, on the board, or in any log. Steps 4 to 6 and every way back were tried on 27 December with five made-up people, on a copy of Wednesday's release. Steps 1 to 3 are the usual release.

## Before
- [ ] Muheez has said yes to the three people, and the privacy check is done.
- [ ] `coach-open-again.sql` and "This answer isn't right" (#938) are on `main`, and all checks are green.
- [ ] Look at what's left to spend, in the private SQL editor. Production's part is $5, for all four people together:
```sql
select budget_period, budget_micros / 1e6 as pot, (select round(coalesce(sum(coalesce(cost_micros, reserved_micros)), 0) / 1e6, 2) from private.coach_calls) as used from private.coach_settings;
```

## The night
| | Do | Check | The way back |
| --- | --- | --- | --- |
| 1 | **Backups** → `backup`, `production` | Green, tonight's time | Nothing to undo |
| 2 | **Database migrations**, `production` | Green. The coach still works for the owner, with no new button | None needed: its switch is off, so nobody sees a change |
| 3 | The app's release, which follows by itself. Then the **Workers** run it starts | Both green. The Worker's health says `service_key`, `model` and `version` are true. Don't go on before the Worker is live: until then a message over 600 characters gets "The coach couldn't answer that", with the words kept | **Go live** → `oneoff` → `coach-close.sql` closes the coach for everyone at once. Nothing else in WMT changes |
| 4 | **Go live** → `oneoff` → `coach-report-on.sql` | It prints that it's on. The owner opens the coach again and sees "This answer isn't right" under an answer | `coach-report-off.sql`. Read what's in Admin → Problems first |
| 5 | Add the three: the first script below, in the private SQL editor | It prints **4** people. Anything else: it changed nothing and says why | The second script, once for each person |
| 6 | Muheez tells the three. The offer is on **Goals**, once they close the app and open it again | Each sees "Plan with me", ticks two boxes, and starts | As step 5 |

**Don't run `coach-open-owner.sql` again.** With more than one person on the list it stops and changes nothing. After `coach-close.sql`, use `coach-open-again.sql`: it opens the coach for the people already on the list, and adds nobody.

## The next morning
- [ ] The spending query above. Under $1 left: tell Muheez before it runs out.
- [ ] Admin → Problems → Coach answers, on the owner's account.

## What the three can expect
- **Stop** (You → Settings) deletes their chats and what they reported at once. Goals they saved stay. They're still on the list, so they may agree again.
- **Taken off the list:** it works at once, also in the middle of a chat. They read "The coach is closed for now", with the WhatsApp and Call links. Their goals stay. Their chats stay until they tap Stop, or for 30 days. Put back on the list, they carry on without agreeing again.
- **The $5 is used up:** all four read "The coach is resting". Words of distress on our own list still get our screen.

## The scripts
Paste into the private SQL editor and put the emails in there. Never save it with the emails in it.
```sql
-- THE COACH: add three people. For the private SQL editor only: never save this with the emails in it, and never put it in the repo.
-- It changes nothing unless all three are found, are active members of WMT and have said they're adults. Prints counts only.
begin;
do $$
declare
  v_emails text[] := array['FIRST', 'SECOND', 'THIRD'];
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_ids uuid[];
begin
  select array_agg(distinct u.id) into v_ids
    from auth.users u
    join public.memberships m on m.user_id = u.id and m.space_id = v_space and m.status = 'active'
    join public.profiles p on p.id = u.id and p.adult_confirmed_at is not null
   where lower(u.email) = any (select lower(btrim(e)) from unnest(v_emails) e);
  if coalesce(cardinality(v_ids), 0) <> 3 then
    raise exception 'Nothing was changed: % of 3 were found as active adult members', coalesce(cardinality(v_ids), 0);
  end if;
  insert into private.coach_people (user_id) select unnest(v_ids) on conflict do nothing;
end $$;
commit;
select (select count(*) from private.coach_people) as people_on_the_list, (select max_members from private.coach_settings) as places;
```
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
