-- F-02 step 2 drill (#478): the synthetic accounts the drill uses. Only qa-proof+N@example.test
-- accounts with an active membership, and none with a push device that isn't the fake push service,
-- so no reminder can reach a real phone. Shared by the seed and the guard.
create temporary view drill_accounts as
select distinct on (u.id) u.id as user_id, m.space_id
  from auth.users u
  join public.profiles p on p.id = u.id
  join public.memberships m on m.user_id = u.id and m.status = 'active'
 where u.email ~ '^qa-proof\+\d+@example\.test$'
   and not exists (select 1 from public.push_subscriptions s
                    where s.user_id = u.id and s.endpoint not like :'sink' || '/drill/%')
 order by u.id, m.created_at;
