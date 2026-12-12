\set ON_ERROR_STOP on
begin read only;
select set_config('wmt.e2e_email', :'email', true);
do $$
declare
  v_email text := current_setting('wmt.e2e_email');
  v_user uuid;
  v_space uuid;
  v_count int;
begin
  if v_email !~ '^qa-e2e\+pr\d+-r\d+-a\d+-miss[01]@example\.test$' then raise exception 'Not a dedicated fixture'; end if;
  select id into strict v_user from auth.users where email=v_email;
  select id into strict v_space from public.spaces where slug='wmt';
  select count(*) into v_count from public.miss_items
   where owner_id=v_user and member_id=v_user and space_id=v_space and status='open'
     and due_at>now() and kind in ('reflection_note','donation');
  if v_count<>2 then raise exception 'AP-04 fixture expected two future-due open items, got %',v_count; end if;
  if not exists(select 1 from public.member_stats where user_id=v_user and space_id=v_space and coins>=100) then raise exception 'AP-04 fixture lacks bailout coins'; end if;
end $$;
rollback;
select 'AP-04: dedicated missed-day fixture ready; two items and sufficient coins' as result;
