-- TIDY-LABELS (Reviewer, 19 Dec, Muheez said yes): members on v2 shouldn't be reminded of the old app.
-- Renames the labels the move writes, wherever a member can see them. Amounts, days and keys don't change.
-- Safe to run again (after tonight's move, and after any later "Move me").
do $tidy$
declare n int; r jsonb := '{}';
begin
  update public.goals set title = initcap(pillar::text)
   where title like '% (moved from old app)';
  get diagnostics n = row_count; r := r || jsonb_build_object('goals', n);

  update public.free_days set reason = 'Free day'
   where reason = 'Free day (moved from old app)';
  get diagnostics n = row_count; r := r || jsonb_build_object('free_days', n);

  update public.coin_ledger set reason = 'Coins from your history'
   where reason = 'Moved from the old app: coins come from its history';
  get diagnostics n = row_count; r := r || jsonb_build_object('coin_settles', n);

  update public.coin_ledger set reason = upper(left(substr(reason, 10), 1)) || substr(reason, 11)
   where reason like 'Old app: %';
  get diagnostics n = row_count; r := r || jsonb_build_object('coin_history', n);

  begin
    update public.xp_ledger set reason = 'XP from your history'
     where reason = 'Moved from the old app: coins come from its history';
    get diagnostics n = row_count; r := r || jsonb_build_object('xp_settles', n);
  exception when others then r := r || jsonb_build_object('xp_settles', 'skipped: ' || sqlerrm);
  end;

  begin
    update public.payments set gateway_response = 'Confirmed by an admin'
     where gateway_response = 'Moved from the old app (confirmed by an admin)';
    get diagnostics n = row_count; r := r || jsonb_build_object('payments', n);
  exception when others then r := r || jsonb_build_object('payments', 'skipped: ' || sqlerrm);
  end;

  raise notice 'TIDY-LABELS: %', r;
  perform set_config('tidy.result', r::text, false);
end
$tidy$;
select current_setting('tidy.result') as tidy_labels;
