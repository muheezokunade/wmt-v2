-- MG-01 part 2, slice 3: payments and the journal (docs/migration-map.md; Dec-42).
-- After migration.run and migration.run_history, migration.run_records(p_email, p_cutover):
--   10. membership payments the old app's admins confirmed: a successful payment (reference
--       legacy-<old id>, verified when it was confirmed) on a paid invoice for its month; if the
--       latest paid month is still running, the membership is active to its end (renewal then
--       comes as a renew link: there's no saved card from the old app).
--   11. the journal: each entry's day, mood, gratitude and reflection (the old app's sections
--       joined under headings), and who it was shared with (family, buddy, mentor; D-18).
-- Old amounts are naira (₦5,000); kept as kobo here. Journal images come with the files move.

create table migration.old_membership_payments (id uuid primary key, user_id uuid not null, month_start date not null,
                                                amount integer not null, confirmed boolean not null default false,
                                                confirmed_at timestamptz);
create table migration.old_journal_entries (id uuid primary key, user_id uuid not null, entry_date date not null, mood text,
                                            went_well text, challenge text, gratitude text, tomorrow_commitment text, body text);
create table migration.old_journal_shares (id uuid primary key, entry_id uuid not null, shared_with_user_id uuid, share_type text);

create function migration.run_records(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_now timestamptz := coalesce(p_cutover::timestamptz, private.rules_now());
  v_plan public.member_plans;
  m record;
  r record;
  v_invoice uuid;
  v_latest date;
  v_payments integer := 0;
  v_entries integer := 0;
  v_n integer;
begin
  if v_space is null then raise exception 'no WMT space'; end if;
  select * into v_plan from public.member_plans where space_id = v_space and active order by created_at limit 1;

  for m in select u.id as old_id, im.new_id as uid
             from migration.old_users u
             join migration.id_map im on im.old_table = 'users' and im.old_id = u.id::text
            where p_email is null or lower(u.email) = lower(p_email)
            order by u.id loop

    -- 10. Confirmed membership payments, each once.
    for r in select * from migration.old_membership_payments
              where user_id = m.old_id and confirmed and confirmed_at is not null order by month_start loop
      continue when exists (select 1 from public.payments where reference = 'legacy-' || r.id);
      insert into public.invoices (space_id, user_id, kind, amount_kobo, currency, status, period_start, period_end, due_at, paid_at)
      values (v_space, m.uid, 'membership', case when r.amount >= 100000 then r.amount else r.amount * 100 end, 'NGN', 'paid',
              r.month_start, (r.month_start + interval '1 month'), r.month_start, r.confirmed_at)
      returning id into v_invoice;
      insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, kind, status, channel,
                                   paid_at, verified_at, gateway_response)
      values (v_space, m.uid, v_invoice, 'legacy-' || r.id, case when r.amount >= 100000 then r.amount else r.amount * 100 end, 'NGN',
              'membership', 'success', 'other', r.confirmed_at, r.confirmed_at, 'Moved from the old app (confirmed by an admin)');
      v_payments := v_payments + 1;
    end loop;

    -- The latest paid month still running: active to its end.
    select max(month_start) into v_latest from migration.old_membership_payments
     where user_id = m.old_id and confirmed and confirmed_at is not null;
    if v_latest is not null and v_plan.id is not null and (v_latest + interval '1 month') > v_now
       and not exists (select 1 from public.subscriptions where space_id = v_space and user_id = m.uid and status not in ('cancelled', 'ended')) then
      insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
      values (v_space, m.uid, v_plan.id, 'active', v_latest, v_latest + interval '1 month', v_latest + interval '1 month');
    end if;

    -- 11. The journal, each day once (a v2 entry the member already wrote that day wins).
    insert into public.journal_entries (space_id, user_id, day, mood, gratitude, reflection, share_with, share_with_family, client_id, closed_at)
    select v_space, m.uid, e.entry_date,
           case lower(coalesce(e.mood, '')) when 'great' then 5 when 'good' then 4 when 'steady' then 3 when 'okay' then 3
                                            when 'low' then 2 when 'hard' then 1 end,
           nullif(left(btrim(coalesce(e.gratitude, '')), 200), ''),
           nullif(left(btrim(concat_ws(E'\n\n',
             case when nullif(btrim(e.went_well), '') is not null then 'What went well: ' || btrim(e.went_well) end,
             case when nullif(btrim(e.challenge), '') is not null then 'What was hard: ' || btrim(e.challenge) end,
             case when nullif(btrim(e.body), '') is not null then btrim(e.body) end,
             case when nullif(btrim(e.tomorrow_commitment), '') is not null then 'Tomorrow: ' || btrim(e.tomorrow_commitment) end)), 2000), ''),
           coalesce((select array_agg(distinct t order by t) from (
                       select case when lower(sh.share_type) ~ 'family' then 'family'
                                   when lower(sh.share_type) ~ 'buddy' then 'buddy'
                                   when lower(sh.share_type) ~ '(mentor|support)' then 'mentor' end as t
                         from migration.old_journal_shares sh where sh.entry_id = e.id) x where t is not null), '{}'),
           exists (select 1 from migration.old_journal_shares sh where sh.entry_id = e.id and lower(sh.share_type) ~ 'family'),
           migration.stable_uuid('journal:' || e.id),
           (e.entry_date + time '21:00') at time zone 'Africa/Lagos'
      from migration.old_journal_entries e
     where e.user_id = m.old_id and e.entry_date < v_now::date
    on conflict (space_id, user_id, day) do nothing;
    get diagnostics v_n = row_count;
    v_entries := v_entries + v_n;
  end loop;

  return jsonb_build_object('payments', v_payments, 'journal_entries', v_entries);
end;
$$;

revoke all on all tables in schema migration from public, anon, authenticated;
revoke execute on all functions in schema migration from public, anon, authenticated;
