-- Read-only (Muheez, 24 Dec): can one member pay for January in the app yet, and what has been recorded for them. Found by
-- a few letters. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\x on
select p.first_name, u.email, u.last_sign_in_at::timestamp(0) as last_sign_in, m.role, m.status, m.created_at::timestamp(0) as joined,
       s.status as membership, s.current_period_end, s.next_charge_at, pl.interval_months, pl.amount_kobo, (s.payment_method_id is not null) as card,
       s.current_period_end - interval '7 days' as can_pay_from,
       (select string_agg(x.status || ' ' || x.amount_kobo || ' ' || x.created_at::timestamp(0) || coalesce(' ' || x.reference, ''), '; ' order by x.created_at) from public.payments x where x.user_id = p.id) as payments
  from public.profiles p join auth.users u on u.id = p.id
  join public.memberships m on m.user_id = p.id and m.space_id = (select id from public.spaces where slug = 'wmt')
  left join public.subscriptions s on s.user_id = p.id and s.space_id = m.space_id
  left join public.member_plans pl on pl.id = s.plan_id
 where p.first_name ~* '^n.{1,2}[ck].' or u.email ~* '^n.{1,2}[ck]o';
select (select count(*) from public.payments where status = 'success' and reference like 'wmt\_%') as paid_in_the_app,
       (select count(*) from public.payments where status = 'pending') as pending;
rollback;
