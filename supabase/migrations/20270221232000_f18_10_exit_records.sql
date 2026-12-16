-- F18-10 (F-18 review, #271): exit records didn't follow DEC-32.
--
-- DEC-32 keeps payment, invoice and subscription rows after an account is deleted, with the person
-- removed (user_id set null). membership_exits didn't: user_id was on delete cascade, so a member
-- deleting her account erased her exit row (the exit charge she owed, or had paid), while its
-- membership.exit_fee_settled audit row still pointed at it. And settled_by had no delete rule, so
-- an owner or admin who had ever settled an exit charge could not delete her account at all
-- (membership_exits_settled_by_fkey blocked private.delete_account).
--
-- Fix: both keys set null, like payments and subscriptions. The exit row, its amount and its
-- settlement stay; only the person goes.

alter table public.membership_exits alter column user_id drop not null;
alter table public.membership_exits drop constraint membership_exits_user_id_fkey,
  add constraint membership_exits_user_id_fkey foreign key (user_id) references public.profiles (id) on delete set null;
alter table public.membership_exits drop constraint membership_exits_settled_by_fkey,
  add constraint membership_exits_settled_by_fkey foreign key (settled_by) references public.profiles (id) on delete set null;
