-- Trial only: an action whose removal an admin approved on the month's last day doesn't come back in the new month.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) <> length(p_old) then raise exception '% has changed', p_fn; end if;
  execute replace(def, p_old, p_new);
end $$;
select pg_temp.patch('private.carry_goals(uuid,uuid,date,date,date)', $o$and n.effective_from > t.effective_from and n.effective_from <= v_last + 1);$o$,
 $n$and n.effective_from > t.effective_from and n.effective_from <= v_last + 1)
       and not exists (select 1 from public.action_requests r where r.series_id = t.series_id and r.user_id = t.owner_id and r.space_id = t.space_id
                         and r.kind = 'delete' and r.status = 'approved' and r.effective_from = t.effective_to + 1);$n$);
select pg_temp.patch('public.confirm_month_plan(uuid,date,jsonb)', $o$and n.effective_from > t.effective_from and n.effective_from <= p_month);$o$,
 $n$and n.effective_from > t.effective_from and n.effective_from <= p_month)
         and not exists (select 1 from public.action_requests r where r.series_id = t.series_id and r.user_id = t.owner_id and r.space_id = t.space_id
                           and r.kind = 'delete' and r.status = 'approved' and r.effective_from = t.effective_to + 1);$n$);
drop function pg_temp.patch(regprocedure, text, text);
