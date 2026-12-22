-- Read-only (Muheez, 22 Dec): how many people asked for their account to be deleted, and how many of them still have a
-- live membership or a saved card, before anything on production ends or deletes them. Counts only, names nobody.
-- PRIVATE all the same, because the numbers are small. Delete after use.
begin transaction read only;
\x on
with asked as (select id, deletion_requested_at from public.profiles where deletion_requested_at is not null)
select count(*) as asked_for_deletion,
       count(*) filter (where exists (select 1 from public.subscriptions s where s.user_id = a.id and s.status <> 'ended')) as with_a_live_membership,
       count(*) filter (where exists (select 1 from public.subscriptions s where s.user_id = a.id and s.status <> 'ended' and s.next_charge_at is not null)) as with_a_next_charge,
       (select min(s.next_charge_at)::date from public.subscriptions s join asked x on x.id = s.user_id where s.status <> 'ended') as first_next_charge,
       count(*) filter (where exists (select 1 from public.payment_methods m join public.billing_customers c on c.id = m.customer_id
                                       where c.user_id = a.id and m.disabled_at is null)) as with_a_saved_card,
       count(*) filter (where exists (select 1 from public.memberships m where m.user_id = a.id and m.status = 'active')) as still_in_a_space,
       min(a.deletion_requested_at)::date as first_asked, max(a.deletion_requested_at)::date as last_asked
  from asked a;
rollback;
