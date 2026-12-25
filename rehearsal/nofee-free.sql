-- After 870000: the owner makes 30 members free (some in their grace, some paid ahead), one by one, while the others tick and pay.
\set ON_ERROR_STOP on
select answer, count(*) from (select rehearsal.free(n, true) as answer from rehearsal.people where kind = 'member' and n % 20 = 1) x group by 1;
select count(*) as free_now from private.fee_free;
select count(*) as fees_running_for_free from public.subscriptions s join private.fee_free f using (space_id, user_id) where s.status not in ('ended', 'cancelled');
select count(*) as pending_for_free from public.payments p join private.fee_free f using (space_id, user_id) where p.status = 'pending' and p.created_at > now() - interval '1 hour';
