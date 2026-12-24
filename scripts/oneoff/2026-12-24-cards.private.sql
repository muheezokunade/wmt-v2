-- One-off, read-only, counts only (Muheez, 23 Dec): membership cards after a full refund.
begin transaction read only;
with
hit as (
  select a.id, a.space_id, a.actor_id as user_id, a.created_at
    from public.audit_log a join public.payments p on p.id = a.target_id
   where a.action = 'card.updated' and p.kind = 'membership'),
removed as (
  select s.id as sub_id, s.space_id, s.user_id, s.status, s.payment_method_id, max(a.created_at) as at
    from public.audit_log a join public.subscriptions s on s.id = a.target_id
   where a.action = 'subscription.card_removed'
   group by s.id),
back as (
  select r.* from removed r
   where r.payment_method_id is not null
     and not exists (select 1 from public.audit_log a join public.payments p on p.id = a.target_id
                      where a.action = 'card.updated' and p.kind = 'other' and a.space_id = r.space_id and a.actor_id = r.user_id and a.created_at > r.at)
     and not exists (select 1 from public.payments p where p.space_id = r.space_id and p.user_id = r.user_id and p.status in ('success', 'reversed')
                      and p.payment_method_id is not null and p.reference not like 'wmt\_r%' and p.verified_at > r.at))
select
  (select count(*) from hit) as ran_card_step_by_mistake,
  (select count(distinct (space_id, user_id)) from hit) as members_it_ran_for,
  (select count(*) from removed) as cards_taken_off_by_refund,
  (select count(*) from back) as card_back_without_their_choice,
  (select count(*) from back where status in ('trialing', 'active', 'past_due', 'blocked')) as of_those_still_running,
  (select count(*) from back b where exists (select 1 from public.payments p where p.space_id = b.space_id and p.user_id = b.user_id
      and p.reference like 'wmt\_r%' and p.status = 'success' and p.verified_at > b.at)) as of_those_charged_since;
rollback;
