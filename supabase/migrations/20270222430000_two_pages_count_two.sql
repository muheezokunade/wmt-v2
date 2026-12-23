-- TWO-PAGES (#27, Claude 9's ten-day walk, 23 Dec): the welcome's "Read 2 pages of Qur'an", and the same example goal, aimed
-- for 60 pages but counted 1 page a tick, so thirty perfect days came to 30 of 60 and "Missed". New ones count 2 (in the app).
--
-- This corrects the ones already saved, exactly as the app wrote them: the same words, in a goal measured in pages, still
-- counting 1. This month's goals and later ones only, so no month already reviewed changes. Days already ticked this
-- month count 2 pages each from now on. Nothing else about the action changes, and no coins or XP depend on it.
-- Count first, without changing anything: scripts/oneoff/two-pages-count.sql.
update public.tasks t set amount = 2
  from public.goals g
 where g.id = t.goal_id and t.amount = 1 and t.title = 'Read 2 pages of Qur''an' and lower(btrim(g.target_unit)) = 'pages'
   and g.month >= date_trunc('month', private.rules_now() at time zone private.member_time_zone(g.space_id, g.owner_id))::date;
