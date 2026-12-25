-- CARD-CHANGE-ONLY: a membership payment leaves the card on the membership as it was; a card change sets it. Synthetic; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);

insert into auth.users (id, email) values ('5c0a0000-0000-4000-8000-0000000000e1', 'card-1@example.test');
insert into public.spaces (id, slug, name) values ('5c0a0000-0000-4000-8000-0000000000a1', 'card-change', 'Card change, disposable');
insert into public.space_settings (space_id) values ('5c0a0000-0000-4000-8000-0000000000a1');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('5c0a0000-0000-4000-8000-0000000000b1', '5c0a0000-0000-4000-8000-0000000000a1', 'Plan', 500000);
insert into public.memberships (space_id, user_id) values ('5c0a0000-0000-4000-8000-0000000000a1', '5c0a0000-0000-4000-8000-0000000000e1');
insert into public.billing_customers (id, space_id, user_id, email) values ('5c0a0000-0000-4000-8000-0000000000c1', '5c0a0000-0000-4000-8000-0000000000a1', '5c0a0000-0000-4000-8000-0000000000e1', 'card-1@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, last4, reusable, is_default)
values ('5c0a0000-0000-4000-8000-0000000000d1', '5c0a0000-0000-4000-8000-0000000000a1', '5c0a0000-0000-4000-8000-0000000000c1', 'AUTH_card_change_only', '4081', true, true);
delete from public.subscriptions where user_id = '5c0a0000-0000-4000-8000-0000000000e1';
-- No card on the membership.
insert into public.subscriptions (space_id, user_id, plan_id, status) values ('5c0a0000-0000-4000-8000-0000000000a1', '5c0a0000-0000-4000-8000-0000000000e1', '5c0a0000-0000-4000-8000-0000000000b1', 'past_due');

create function pg_temp.pays(p_reference text, p_kind public.payment_kind, p_kobo bigint) returns text language plpgsql as $$ begin
  insert into public.payments (space_id, user_id, reference, amount_kobo, kind)
  values ('5c0a0000-0000-4000-8000-0000000000a1', '5c0a0000-0000-4000-8000-0000000000e1', p_reference, p_kobo, p_kind);
  return public.apply_payment_success(p_reference, jsonb_build_object('status', 'success', 'amount', p_kobo, 'currency', 'NGN', 'channel', 'bank_transfer'));
end $$;
create function pg_temp.card() returns uuid language sql as $$ select payment_method_id from public.subscriptions where user_id = '5c0a0000-0000-4000-8000-0000000000e1' $$;
create function pg_temp.lines() returns integer language sql as $$ select count(*)::int from public.audit_log where space_id = '5c0a0000-0000-4000-8000-0000000000a1' and action = 'card.updated' $$;

select is(pg_temp.pays('wmt_c0ffee00000000000000000000000001', 'membership', 500000), 'applied', 'a membership payment is paid');
select is(pg_temp.card(), null, 'and leaves the card on the membership as it was');
select is(pg_temp.lines(), 0, 'with nothing said about a card');
select is(pg_temp.pays('wmt_cc0ffee0000000000000000000000002', 'other', 5000), 'applied', 'a card change is paid');
select is(pg_temp.card(), '5c0a0000-0000-4000-8000-0000000000d1'::uuid, 'and puts the card on the membership');
select is(pg_temp.lines(), 1, 'and says so once');

select * from finish();
rollback;
