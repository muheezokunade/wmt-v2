-- private.expire_pardons()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270220108000_pardon_expiry.sql
--   20270221192500_f19_r2_removed_members.sql

CREATE OR REPLACE FUNCTION private.expire_pardons()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  n integer := 0;
begin
  for r in select * from public.pardon_requests
            where status = 'open' and created_at <= now() - interval '7 days'
            for update skip locked loop
    update public.pardon_requests set status = 'rejected', decided_at = now() where id = r.id;
    if r.requested_by is not null then
      perform private.settle('coin_ledger', r.space_id, r.requested_by, 'pardon:' || r.id || ':expired', 10,
                             'Pardon request expired: your 10 coins back', r.day);
    end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'pardon.expired', 'pardon_requests', r.id, jsonb_build_object('refunded', r.requested_by is not null));
    perform private.queue_notification(r.space_id, u, 'system', 'Pardon request expired',
              'The panel didn''t decide within 7 days, so the pardon for ' || to_char(r.day, 'Dy FMDD Mon') || ' wasn''t granted.'
              || case when u = r.requested_by then ' Your 10 coins are back.' else '' end,
              '/you/grace', 'pardon-expired:' || r.id || ':' || u)
       from (select unnest(array_remove(array[r.member_id, r.requested_by], null)) as u
             union
             select pr.user_id from public.pardon_reviewers pr
              where pr.space_id = r.space_id and pr.active and private.on_pardon_panel(pr.space_id, pr.user_id) and pr.user_id not in (r.member_id, coalesce(r.requested_by, r.member_id))) people;
    n := n + 1;
  end loop;
  return n;
end;
$function$;
