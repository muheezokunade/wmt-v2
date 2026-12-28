-- Renumbered (Reviewer, #830 25 Dec 15:41): first written as 20270222910000; it applies after the fee deadline (940000), so its number is 950000.
-- FEE-WORDS (Muheez's change of direction, 25 Dec; Reviewer, #830 12:42 and 13:57): the notices about the fee and the
-- first days lead with what the member gets. "Your 10 days" (the group's own number) "are to see if the WMT community is
-- where you want to be"; the fee is "an administrative fee … to keep the platform and community running". Amounts and
-- deadlines stay exact. Plain titles stay where something is due: "Your membership is due today", "Last day to pay".
-- Words only: no rule, date or amount changes. Each edit stops this update if the text it replaces has changed.
do $$
declare
  def text;
  edits text[][] := array[
    -- The free days' notices: the group's number of days is read with the plan.
    array['private.trial_payments()',
          'select x.*, p.amount_kobo, p.currency, private.member_time_zone(x.space_id, x.user_id) as tz',
          'select x.*, p.amount_kobo, p.currency, p.trial_days, private.member_time_zone(x.space_id, x.user_id) as tz'],
    -- 3 days before they end.
    array['private.trial_payments()',
          'case when s.under_notice then v_name || '' is free for you until '' || v_end else ''Your free days end '' || v_end end,',
          'case when s.under_notice then v_name || '' has an administrative fee from '' || v_end
             else ''Your '' || coalesce(nullif(s.trial_days, 0)::text || '' days'', ''free days'') || '' end '' || v_end end,'],
    array['private.trial_payments()',
          'case when s.under_notice then ''After that it’s '' || v_fee || '' a month. Pay or leave from Membership: you’re never charged unless you pay.''
             else ''Pay '' || v_fee || '' from Membership to keep going. You keep your free days: your paid month starts when they end.'' end,',
          'case when s.under_notice then v_fee || '' a month, to keep the platform and community running. Stay by paying from Membership, or leave: you’re never charged unless you pay.''
             else ''If WMT is working for you, stay with us: '' || v_fee || '' a month keeps the platform and community running. Pay now, and your month starts when your ''
                  || coalesce(nullif(s.trial_days, 0)::text || '' days'', ''free days'') || '' end.'' end,'],
    -- When they end.
    array['private.trial_payments()',
          'case when s.under_notice then v_name || '' isn’t free any more'' else ''Your free days have ended'' end,
        ''Pay '' || v_fee || '' on your Membership page by ''',
          'case when s.under_notice then v_name || '' isn’t free any more''
             else ''Your '' || coalesce(nullif(s.trial_days, 0)::text || '' days'', ''free days'') || '' have ended'' end,
        case when s.under_notice then ''Pay '' else ''To stay with us, pay '' end || v_fee || '' from Membership by '''],
    array['private.trial_payments()',
          '|| case when private.paused_by_more_than_fee(s.space_id, s.user_id) then ''.'' else '' to keep ticking.'' end, ''/you/membership'', ''trial-ended:'' || s.id, true);',
          '|| case when private.paused_by_more_than_fee(s.space_id, s.user_id) then ''.''
                  when s.under_notice then '' to keep ticking.'' else '' and keep ticking.'' end, ''/you/membership'', ''trial-ended:'' || s.id, true);'],
    -- The due day, no card: a plain title, the pattern in the line.
    array['public.claim_renewals(integer)',
          'perform private.queue_notification_by_day(r.space_id, r.user_id, ''system'', ''Your membership is due'',
          ''Pay '' || private.money_text(r.amount_kobo, r.currency) || '' from Membership by ''',
          'perform private.queue_notification_by_day(r.space_id, r.user_id, ''system'', ''Your membership is due today'',
          private.money_text(r.amount_kobo, r.currency) || '' keeps the platform and community running. Pay from Membership by '''],
    -- A card refused.
    array['private.renewal_missed(uuid,text)',
          '''system'', ''Your membership payment didn''''t go through'',',
          '''system'', ''This month''''s '' || coalesce((select private.money_text(p.amount_kobo, p.currency) from public.member_plans p where p.id = s.plan_id), ''payment'')
                 || '' didn''''t go through'','],
    -- The evening before, no card: when the next month starts, and the deadline.
    array['private.renewal_reminders()',
          '''system'', ''Your membership is due on '' || to_char(r.next_charge_at at time zone r.tz, ''FMDay FMDD FMMonth''),
        ''Pay '' || v_fee || '' from Membership to keep ticking.'',',
          '''system'', ''Your next month starts '' || to_char(r.next_charge_at at time zone r.tz, ''FMDay FMDD FMMonth''),
        ''Pay '' || v_fee || '' from Membership by '' || private.deadline_words(r.space_id, r.user_id, private.fee_deadline(r.space_id, r.user_id, r.next_charge_at))
          || '' to keep ticking.'','],
    -- 3, 6 or 12 months, 7 days before, no card: the deadline, not the due day.
    array['private.renewal_reminders()',
          '''Your '' || r.interval_months || ''-month membership is due in 7 days'',
        ''Pay '' || v_fee || '' from Membership by '' || to_char(r.next_charge_at at time zone r.tz, ''FMDD Mon'') || '' to keep ticking.'',',
          '''Your '' || r.interval_months || '' months renew on '' || to_char(r.next_charge_at at time zone r.tz, ''FMDay FMDD FMMonth''),
        ''Pay '' || v_fee || '' from Membership by '' || private.deadline_words(r.space_id, r.user_id, private.fee_deadline(r.space_id, r.user_id, r.next_charge_at))
          || '' to keep ticking.'','],
    -- Joining a group with a fee and no free days.
    array['private.joined_priced_space()',
          'perform private.queue_notification(new.space_id, new.user_id, ''system'', ''Pay to get started'',
    (select name from public.spaces where id = new.space_id) || '' is '' || private.money_text(v_plan.amount_kobo, v_plan.currency) || '' a month. Pay from Membership to start ticking.'',',
          'perform private.queue_notification(new.space_id, new.user_id, ''system'', ''Welcome to '' || (select name from public.spaces where id = new.space_id),
    ''There’s an administrative fee of '' || private.money_text(v_plan.amount_kobo, v_plan.currency) || '' a month to keep the platform and community running. Pay from Membership to start ticking.'',']
  ];
  i int;
begin
  for i in 1 .. array_length(edits, 1) loop
    def := pg_get_functiondef(edits[i][1]::regprocedure);
    if (length(def) - length(replace(def, edits[i][2], ''))) / length(edits[i][2]) <> 1 then
      raise exception 'FEE-WORDS: % has changed (edit %); update this migration', edits[i][1], i;
    end if;
    execute replace(def, edits[i][2], edits[i][3]);
  end loop;
end $$;
