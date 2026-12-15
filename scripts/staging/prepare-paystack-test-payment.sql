-- Begin one ordinary pending membership payment for an existing synthetic member.
-- A durable pending/paid row prevents second attempts, even when the provider times out.
\set ON_ERROR_STOP on
begin;
select set_config('wmt.pay03_name', :'first_name', true) as _name \gset
do $$
declare
  f record;
  prepared jsonb;
begin
  select m.user_id, m.space_id, u.email into strict f
    from public.memberships m join public.spaces s on s.id=m.space_id and s.slug='wmt'
    join public.profiles profile on profile.id=m.user_id join auth.users u on u.id=profile.id
    where m.role='member' and m.status='active'
      and lower(profile.first_name)=lower(btrim(current_setting('wmt.pay03_name')))
      and u.email ~ '^wmt-staging-[a-z0-9-]+@example\.test$'
    for update of m;
  if exists (select 1 from public.payments existing where existing.user_id=f.user_id and existing.space_id=f.space_id) then
    raise exception 'Select one unused synthetic WMT member; do not rerun the payment';
  end if;
  prepared := public.begin_membership_payment(f.space_id,f.user_id,f.email);
  if prepared->>'currency' is distinct from 'NGN' or coalesce((prepared->>'amount_kobo')::integer,0) not between 1 and 1000000 then
    raise exception 'Synthetic membership amount outside the preflight limit';
  end if;
  perform set_config('wmt.pay03_prepared',(prepared || jsonb_build_object('email',f.email))::text,true);
exception when no_data_found or too_many_rows then
  raise exception 'Expected one active synthetic WMT member with this first name';
end $$;
select current_setting('wmt.pay03_prepared');
commit;
