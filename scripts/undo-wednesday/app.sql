-- The app as it was, after the undo: every member opens Today (today_start, my_day) and the owner opens the members' list.
-- Any refusal is printed. Then 21, who accepted the rules on 1 January and stopped, finishes Welcome.
begin;
select pg_temp.at(:'resume'::timestamptz);
do $$
declare r record; v_errs text := '';
begin
  for r in select right(m.user_id::text, 2) as p from public.memberships m where m.space_id = pg_temp.s() and m.status = 'active' order by 1 loop
    begin
      perform pg_temp.as_(r.p);
      perform public.today_start(pg_temp.s(), null);
      perform public.my_day(pg_temp.s());
      perform pg_temp.me();
    exception when others then perform pg_temp.me(); v_errs := v_errs || r.p || ': ' || sqlerrm || '; ';
    end;
  end loop;
  perform pg_temp.log('everyone', 'Today opens', coalesce(nullif(v_errs, ''), 'for all'));
end $$;
do $$
declare v text;
begin
  perform pg_temp.as_('21');
  begin perform public.complete_onboarding(pg_temp.s()); v := 'finished';
  exception when others then v := 'refused: ' || sqlerrm; end;
  perform pg_temp.me();
  perform pg_temp.log('21', 'finishes Welcome', v);
  if v <> 'finished' then
    perform pg_temp.as_('21');
    begin perform public.accept_covenant(pg_temp.s()); perform public.complete_onboarding(pg_temp.s()); v := 'accepts again, then finished';
    exception when others then v := 'still refused: ' || sqlerrm; end;
    perform pg_temp.me();
    perform pg_temp.log('21', 'finishes Welcome', v);
  end if;
end $$;
commit;
