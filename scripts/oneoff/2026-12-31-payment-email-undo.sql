-- PAYMENT-EMAIL undo (20270222997595), by itself. Staging first; on production only with Muheez.
-- FIRST turn it off: payment-email-off.sql stops it at once, and is enough unless the update itself has to go.
-- ORDER: any. In export_my_data it takes out only its own block, whatever newer updates have put around it. No payment function was
-- ever changed, so no payment notices. The Worker: set PAYMENT_EMAIL_SEND off and deploy it before this, or it logs an error a minute.
-- WHAT GOES: the switch, and the outbox with its rows (ids, times and states: which payments an email went out for). An email that has
-- gone can't be called back. CAREFUL: if the update goes in again later, those rows are gone, so move send_from on to that moment
-- before switching it on, or members are emailed a second time.
-- TO PUT IT BACK: take the line 20270222997595 out of supabase_migrations.schema_migrations, then apply the update again. It comes back off.
-- Prints counts only. A second run stops at the first check.
begin;
do $$
declare
  def text;
  v_new text := '  v_out := v_out || jsonb_build_object(''payment_emails'', (   -- PAYMENT-EMAIL' || chr(10) ||
    '    select coalesce(jsonb_agg(jsonb_build_object(''payment_id'', e.payment_id, ''status'', e.status, ''queued_at'', e.queued_at,' || chr(10) ||
    '                                                 ''sent_at'', e.sent_at) order by e.queued_at), ''[]''::jsonb)' || chr(10) ||
    '      from private.payment_emails e where e.user_id = v_user));' || chr(10);
begin
  if to_regclass('private.payment_emails') is null then raise exception 'PAYMENT-EMAIL undo: 20270222997595 is not here, so there is nothing to undo'; end if;
  def := pg_get_functiondef('public.export_my_data()'::regprocedure);
  if (length(def) - length(replace(def, v_new, ''))) / length(v_new) <> 1 then
    raise exception 'PAYMENT-EMAIL undo: export_my_data is not what we expect; nothing was changed';
  end if;
  execute replace(def, v_new, '');
end $$;

drop function public.claim_payment_emails(integer, integer, text);
drop function public.report_payment_email(uuid, text, text);
drop function private.payment_email_facts(uuid);
drop function private.payment_email_last_day(uuid, uuid, timestamptz);
drop table private.payment_emails;
drop table private.payment_email_state;

-- The switch: off, with a line in the audit log if it was on, then gone from both lists.
do $$
declare v_keys text[]; v_list text;
begin
  insert into public.audit_log (space_id, actor_id, action, target_table, details)
  select (select id from public.spaces where slug = 'wmt'), null, 'platform_flag.set', 'platform_flags',
         jsonb_build_object('key', 'payment_email', 'from', true, 'to', false, 'by', 'one-off undo')
    from public.platform_flags where key = 'payment_email' and enabled;
  delete from public.feature_flags where key = 'payment_email';
  delete from public.platform_flags where key = 'payment_email';
  select array_agg(m[1]) into v_keys
    from pg_catalog.pg_constraint c, regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conname = 'platform_flags_key_check' and c.conrelid = 'public.platform_flags'::regclass and m[1] <> 'payment_email';
  if v_keys is null then raise exception 'PAYMENT-EMAIL undo: platform_flags_key_check was not found'; end if;
  select string_agg(quote_literal(k), ', ' order by k) into v_list from unnest(v_keys) k;
  execute 'alter table public.platform_flags drop constraint platform_flags_key_check, add constraint platform_flags_key_check check (key in (' || v_list || '))';
  execute 'alter table public.feature_flags drop constraint feature_flags_key_check, add constraint feature_flags_key_check check (key in (' || v_list || '))';
end $$;

-- Nothing may still point at what has gone.
do $$
declare v_left text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into v_left
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prosrc ~ 'payment_email';
  if v_left is not null then raise exception 'PAYMENT-EMAIL undo: these still point at it: %; nothing was changed', v_left; end if;
end $$;
commit;
select to_regclass('private.payment_emails') is null as outbox_gone,
       not exists (select 1 from public.platform_flags where key = 'payment_email') as switch_gone;
