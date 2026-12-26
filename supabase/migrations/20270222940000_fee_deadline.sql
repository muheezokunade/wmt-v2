-- Renumbered (Reviewer, #830 25 Dec 15:41): first written as 20270222880000; it applies after Saturday's 890000 and 891000, so its number is 940000.
-- FEE-DEADLINE (Reviewer, #830 25 Dec 09:42; for Muheez's yes): the last moment to pay a membership fee is the closing time
-- (11pm) of the 5th day after the day it was due, for everyone, as a newcomer's end of free days already was. Due on 1 January
-- (at 00:00, as real members' are): pay until 11pm on Wednesday 6 January; the 6th counts by its ticks, the 7th is the first
-- blocked day. Paid at 10:59pm on the 6th: no block at all.
--   1. subscriptions.unpaid_since: the day a fee fell due, kept while the card is retried (days 1 and 3), cleared when paid or
--      given more time. Until now renewal_missed worked it back from the deadline (grace_ends_at - 5 days).
--   2. private.fee_deadline(space, user, due): the one rule, used by every path that set "+ 5 days": a renewal refused or with
--      no card, a refund that leaves a fee, the end of free days. Undoing NO-FEE (870000) already uses the same rule.
--   3. Anyone already past due gets the later deadline, never an earlier one. More time granted isn't touched.
--   4. overdue_items: the fee is overdue only after the deadline, so the close at that same minute counts the day by its ticks.
--   5. The words: the deadline with its hour ("by 11pm on Wednesday 6 January"); "Ticking is paused" first, once, and "still
--      paused" never before it or on the same day; a card refused then charged on a retry says "Your payment arrived"; "free
--      days", never "free trial"; and a fee notice to someone whose ticking is also paused for something else doesn't promise
--      that paying lets them tick (with Claude 4's c4-newcomers, #830 10:12 item 7).

-- 1. The due day, a column of its own. One short try at a time, each waiting at most 400 ms for the table, as 800000 does.
do $$
declare
  v_start timestamptz := clock_timestamp();
begin
  loop
    begin
      set local lock_timeout = '400ms';
      alter table public.subscriptions add column if not exists unpaid_since timestamptz;
      exit;
    exception when lock_not_available then
      if clock_timestamp() - v_start > interval '60 seconds' then
        raise exception 'FEE-DEADLINE: subscriptions stayed in use too long; nothing was changed' using errcode = 'P0001';
      end if;
      perform pg_sleep(0.2);
    end;
  end loop;
end $$;
comment on column public.subscriptions.unpaid_since is 'FEE-DEADLINE: when an unpaid fee fell due; kept while retrying, cleared when paid or given more time.';

-- 2. The rule, and the words for a deadline.
create function private.fee_deadline(p_space uuid, p_user uuid, p_due timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select private.lock_at(p_space, p_user, (p_due at time zone private.member_time_zone(p_space, p_user))::date + 5)
$$;
revoke all on function private.fee_deadline(uuid, uuid, timestamptz) from public, anon, authenticated;

-- "11pm on Wednesday 6 January", in the member's own zone.
create function private.deadline_words(p_space uuid, p_user uuid, p_at timestamptz)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(to_char(p_at at time zone private.member_time_zone(p_space, p_user),
                       case when extract(minute from p_at at time zone private.member_time_zone(p_space, p_user)) = 0 then 'FMHH12am' else 'FMHH12:MIam' end))
         || ' on ' || to_char(p_at at time zone private.member_time_zone(p_space, p_user), 'FMDay FMDD FMMonth')
$$;
revoke all on function private.deadline_words(uuid, uuid, timestamptz) from public, anon, authenticated;

-- Item 7: something other than the fee pauses her ticking too, so paying alone wouldn't let her tick.
create function private.paused_by_more_than_fee(p_space uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.overdue_items(p_space, p_user, private.rules_now()) o
                  where not exists (select 1 from public.subscriptions s where s.id = o.id))
$$;
revoke all on function private.paused_by_more_than_fee(uuid, uuid) from public, anon, authenticated;

-- 3. Already past due: the due day kept, and the later of the two deadlines (never earlier).
update public.subscriptions s
   set unpaid_since = coalesce(s.unpaid_since, case when s.current_period_end is null and s.trial_ends_at is not null then s.trial_ends_at
                                                else s.grace_ends_at - interval '5 days' end),
       grace_ends_at = greatest(s.grace_ends_at, private.fee_deadline(s.space_id, s.user_id,
                          case when s.current_period_end is null and s.trial_ends_at is not null then s.trial_ends_at
                               else s.grace_ends_at - interval '5 days' end))
 where s.status = 'past_due' and s.grace_ends_at is not null;

-- 4 and 5. The functions, each edit stopping this update if the text it replaces has changed.
do $$
declare
  def text;
  edits text[][] := array[
    -- The fee is overdue only after its deadline: the close at that minute counts the day by its ticks.
    array['private.overdue_items(uuid,uuid,timestamp with time zone)',
          'and s.grace_ends_at is not null and s.grace_ends_at <= p_at',
          'and s.grace_ends_at is not null and s.grace_ends_at < p_at  -- FEE-DEADLINE: after the close of the 5th day, not at it'],
    array['private.block_lapsed_memberships()',
          'where status = ''past_due'' and grace_ends_at is not null and grace_ends_at <= private.rules_now()',
          'where status = ''past_due'' and grace_ends_at is not null and grace_ends_at < private.rules_now()'],
    -- A date that moves moves the due day with it (Reviewer, #830 10:57, 1): back from deactivation, and a parked group.
    array['public.reactivate_member(uuid,uuid,uuid)',
          'set grace_ends_at = grace_ends_at + v_shift, next_charge_at = next_charge_at + v_shift',
          'set grace_ends_at = grace_ends_at + v_shift, next_charge_at = next_charge_at + v_shift, unpaid_since = unpaid_since + v_shift'],
    array['private.park_space(uuid)',
          'next_charge_at = next_charge_at + c_park, grace_ends_at = grace_ends_at + c_park',
          'next_charge_at = next_charge_at + c_park, grace_ends_at = grace_ends_at + c_park, unpaid_since = unpaid_since + c_park'],
    array['private.unpark_space(uuid)',
          'grace_ends_at = private.unpark(grace_ends_at, v_closed),',
          'grace_ends_at = private.unpark(grace_ends_at, v_closed), unpaid_since = private.unpark(unpaid_since, v_closed),'],
    -- A refused or card-less renewal: the due day from its own column, the deadline by the rule, the words with its hour.
    array['private.renewal_missed(uuid,text)',
          '  v_due := coalesce(s.grace_ends_at - interval ''5 days'', s.next_charge_at, private.rules_now());',
          '  -- FEE-DEADLINE: kept while retrying, and only then: from active, the due day is always the next charge, so a due
  -- day left over from an earlier month is never used (Reviewer, #830 10:57, 2).
  v_due := case when s.status = ''past_due'' then coalesce(s.unpaid_since, s.next_charge_at, private.rules_now())
                else coalesce(s.next_charge_at, private.rules_now()) end;'],
    array['private.renewal_missed(uuid,text)',
          '         grace_ends_at = v_due + interval ''5 days'',',
          '         unpaid_since = v_due,
         -- Never earlier than the deadline she already has (days away or a parked group moved it on).
         grace_ends_at = greatest(case when s.status = ''past_due'' then s.grace_ends_at end, private.fee_deadline(s.space_id, s.user_id, v_due)),'],
    array['private.renewal_missed(uuid,text)',
          '      ''Renew from Membership within 5 days to keep ticking.'',',
          '      ''Renew from Membership by '' || private.deadline_words(s.space_id, s.user_id, private.fee_deadline(s.space_id, s.user_id, v_due))
        || case when private.paused_by_more_than_fee(s.space_id, s.user_id) then ''.'' else '' to keep ticking.'' end,'],
    array['public.claim_renewals(integer)',
          '''Pay '' || private.money_text(r.amount_kobo, r.currency) || '' from Membership within 5 days to keep ticking.'',',
          '''Pay '' || private.money_text(r.amount_kobo, r.currency) || '' from Membership by ''
            || private.deadline_words(r.space_id, r.user_id, private.fee_deadline(r.space_id, r.user_id,
                 (select case when x.status = ''past_due'' then coalesce(x.unpaid_since, x.next_charge_at, private.rules_now())
                              else coalesce(x.next_charge_at, private.rules_now()) end from public.subscriptions x where x.id = r.id)))
            || case when private.paused_by_more_than_fee(r.space_id, r.user_id) then ''.'' else '' to keep ticking.'' end,'],
    -- A refund that leaves nothing paid.
    array['public.apply_payment_reversal(text,text,bigint,bigint)',
          'set status = ''past_due'', grace_ends_at = private.rules_now() + interval ''5 days'', failed_attempts = 0',
          'set status = ''past_due'', unpaid_since = private.rules_now(),
                   grace_ends_at = private.fee_deadline(space_id, user_id, private.rules_now()), failed_attempts = 0'],
    -- The end of free days (the same moment as before: their last day's close, then five days), and the words.
    array['private.trial_payments()',
          'set status = ''past_due'', grace_ends_at = s.trial_ends_at + interval ''5 days'', next_charge_at = null',
          'set status = ''past_due'', unpaid_since = s.trial_ends_at,
             grace_ends_at = private.fee_deadline(s.space_id, s.user_id, s.trial_ends_at), next_charge_at = null'],
    array['private.trial_payments()',
          'case when s.under_notice then v_name || '' is free for you until '' || v_end else ''Your free trial ends '' || v_end end,',
          'case when s.under_notice then v_name || '' is free for you until '' || v_end else ''Your free days end '' || v_end end,'],
    array['private.trial_payments()',
          'case when s.under_notice then v_name || '' isn’t free any more'' else ''Your free trial has ended'' end,',
          'case when s.under_notice then v_name || '' isn’t free any more'' else ''Your free days have ended'' end,'],
    array['private.trial_payments()',
          '''Pay '' || v_fee || '' on your Membership page by ''
          || lower(to_char((s.trial_ends_at + interval ''5 days'') at time zone s.tz, ''FMHH12am''))
          || to_char((s.trial_ends_at + interval ''5 days'') at time zone s.tz, '' FMDay FMDD FMMonth'') || '' to keep ticking.'',',
          '''Pay '' || v_fee || '' on your Membership page by ''
          || private.deadline_words(s.space_id, s.user_id, private.fee_deadline(s.space_id, s.user_id, s.trial_ends_at))
          || case when private.paused_by_more_than_fee(s.space_id, s.user_id) then ''.'' else '' to keep ticking.'' end,'],
    array['private.trial_payments()',
          'jsonb_build_object(''grace_ends_at'', s.trial_ends_at + interval ''5 days''));',
          'jsonb_build_object(''grace_ends_at'', private.fee_deadline(s.space_id, s.user_id, s.trial_ends_at)));'],
    -- The last day to pay: the deadline is that day's close, so that day still counts by its ticks; the next ones don't.
    array['private.trial_payments()',
          '        || case when (s.grace_ends_at at time zone s.tz)::date = (v_now at time zone s.tz)::date then '' today. If not, '' else '' tomorrow. If not, '' end
        || case when not private.counts_on(s.space_id, s.user_id, (s.grace_ends_at at time zone s.tz)::date) then ''''
                when (s.grace_ends_at at time zone s.tz)::date = (v_now at time zone s.tz)::date then ''today is missed and ''
                else ''that day is missed and '' end
        || ''ticking is paused until you pay.'',',
          '        || case when (s.grace_ends_at at time zone s.tz)::date = (v_now at time zone s.tz)::date then '' today.'' else '' tomorrow.'' end
        -- FEE-DEADLINE: unpaid, ticking pauses from the next day, and those days are missed. Item 7: no promise when
        -- something else pauses it too.
        || case when private.paused_by_more_than_fee(s.space_id, s.user_id) then ''''
                else '' If not, ticking pauses from ''
                     || case when (s.grace_ends_at at time zone s.tz)::date = (v_now at time zone s.tz)::date then ''tomorrow'' else ''the day after'' end
                     || case when not private.counts_on(s.space_id, s.user_id, (s.grace_ends_at at time zone s.tz)::date + 1)
                             then '' until you pay.'' else '', and each day until you pay is missed.'' end end,'],
    -- Given more time, or paid: no due day any more.
    array['public.decide_extension(uuid,boolean,date,text)',
          'update public.subscriptions set status = ''active'', failed_attempts = 0, grace_ends_at = null,',
          'update public.subscriptions set status = ''active'', failed_attempts = 0, grace_ends_at = null, unpaid_since = null,'],
    -- The more-time card's refusal names the deadline with its hour (a donation's stays as it was).
    array['public.decide_extension(uuid,boolean,date,text)',
          'left(''Your '' || private.extension_label(r.kind) || '' is still due '' || private.extension_day(r.deadline, r.user_id) || ''.''',
          'left(case when r.kind = ''renewal'' then ''Your '' || private.extension_label(r.kind) || '' is still due: pay by ''
                     || private.deadline_words(r.space_id, r.user_id, r.deadline) || ''.''
                else ''Your '' || private.extension_label(r.kind) || '' is still due '' || private.extension_day(r.deadline, r.user_id) || ''.'' end'],
    array['public.apply_payment_success(text,jsonb)',
          'failed_attempts = 0, grace_ends_at = null, trial_ends_at = null,',
          'failed_attempts = 0, grace_ends_at = null, unpaid_since = null, trial_ends_at = null,'],
    -- Marked paid by the owner: no due day any more.
    array['public.admin_mark_membership_paid(uuid,uuid,text,bigint)',
          'next_charge_at = v_end, failed_attempts = 0, grace_ends_at = null, trial_ends_at = null,',
          'next_charge_at = v_end, failed_attempts = 0, grace_ends_at = null, unpaid_since = null, trial_ends_at = null,'],
    -- Joining a group with a price and no free days: owed at once, so already past its deadline (the edge is now strict).
    array['private.joined_priced_space()',
          'values (new.space_id, new.user_id, v_plan.id, ''past_due'', private.rules_now()) returning id into v_id;',
          'values (new.space_id, new.user_id, v_plan.id, ''past_due'', private.rules_now() - interval ''1 millisecond'') returning id into v_id;'],
    -- B: a card refused, then charged on a retry: the same "Your payment arrived" a transfer gets, however quickly it went.
    array['public.apply_payment_success(text,jsonb)',
          '      perform private.say_late_payment(p, v_start + make_interval(months => v_months));',
          '      perform private.say_late_payment(p, v_start + make_interval(months => v_months));
      if v_sub.failed_attempts > 0 and private.rules_now() - p.created_at <= interval ''30 minutes'' then
        perform private.queue_notification(p.space_id, p.user_id, ''system'', ''Your payment arrived'',
          ''You''''re paid up to '' || to_char((v_start + make_interval(months => v_months)) at time zone private.member_time_zone(p.space_id, p.user_id)
                                        - interval ''1 day'', ''FMDD FMMonth'') || ''.'',
          ''/you/membership'', ''payment-late:'' || p.id);
      end if;']
  ];
  i int;
begin
  for i in 1 .. array_length(edits, 1) loop
    def := pg_get_functiondef(edits[i][1]::regprocedure);
    if (length(def) - length(replace(def, edits[i][2], ''))) / length(edits[i][2]) <> 1 then
      raise exception 'FEE-DEADLINE: % has changed (edit %); update this migration', edits[i][1], i;
    end if;
    execute replace(def, edits[i][2], edits[i][3]);
  end loop;
end $$;

-- A: the morning and evening notices while ticking is paused. "Ticking is paused" once, when it starts (or at 5:30 the next
-- morning if it starts in the quiet hours); "Ticking is still paused" only on later days, morning and evening.
create function private.paused_started_before_today(p_space uuid, p_user uuid, p_day date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Told on an earlier day that it paused, with nothing since that let her tick again.
  select exists (select 1 from public.notifications n
                  where n.space_id = p_space and n.user_id = p_user and n.title = 'Ticking is paused'
                    and (coalesce(n.send_after, n.created_at) at time zone private.member_time_zone(p_space, p_user))::date < p_day
                    and coalesce(n.send_after, n.created_at) >= (select min(o.due_at) from private.overdue_items(p_space, p_user, private.rules_now()) o))
$$;
revoke all on function private.paused_started_before_today(uuid, uuid, date) from public, anon, authenticated;

do $$
declare
  def text := pg_get_functiondef('private.queue_due_notifications()'::regprocedure);
  old text := '      if v_paused is not null then
        if v_local::time >= time ''05:30'' and v_local::time < time ''09:00'' then
          perform private.queue_notification(m.space_id, m.user_id, ''morning'', ''Ticking is paused'', left(v_paused, 200),
            v_paused_url, ''morning:'' || v_day);
          v_queued := v_queued + 1;
        elsif v_local::time >= time ''20:00'' and v_local::time < time ''21:00'' then
          perform private.queue_notification(m.space_id, m.user_id, ''nudge'', ''Ticking is still paused'', left(v_paused, 200),
            v_paused_url, ''nudge:'' || v_day);
          v_queued := v_queued + 1;
        end if;';
  new text := '      if v_paused is not null then
        -- FEE-DEADLINE (A): "Ticking is paused" first and once, from 5:30am to 9pm; "still paused" only on later days.
        if private.paused_started_before_today(m.space_id, m.user_id, v_day) then
          if v_local::time >= time ''05:30'' and v_local::time < time ''09:00'' then
            perform private.queue_notification(m.space_id, m.user_id, ''morning'', ''Ticking is still paused'', left(v_paused, 200),
              v_paused_url, ''morning:'' || v_day);
            v_queued := v_queued + 1;
          elsif v_local::time >= time ''20:00'' and v_local::time < time ''21:00'' then
            perform private.queue_notification(m.space_id, m.user_id, ''nudge'', ''Ticking is still paused'', left(v_paused, 200),
              v_paused_url, ''nudge:'' || v_day);
            v_queued := v_queued + 1;
          end if;
        elsif v_local::time >= time ''05:30'' and v_local::time < time ''21:00''
              and not exists (select 1 from public.notifications n where n.space_id = m.space_id and n.user_id = m.user_id
                                 and n.title = ''Ticking is paused''
                                 and n.created_at >= (select min(o.due_at) from private.overdue_items(m.space_id, m.user_id, v_now) o)) then
          -- Its own key: "Your day is ready" may already hold the morning key for today.
          perform private.queue_notification(m.space_id, m.user_id, ''morning'', ''Ticking is paused'', left(v_paused, 200),
            v_paused_url, ''paused:'' || v_day);
          v_queued := v_queued + 1;
        end if;';
begin
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then
    raise exception 'FEE-DEADLINE: queue_due_notifications has changed; update this migration';
  end if;
  execute replace(def, old, new);
end $$;
