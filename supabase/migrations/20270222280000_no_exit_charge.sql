-- NO-EXIT-CHARGE (Muheez, 22 Dec): leaving WMT costs nothing, on any plan. No charge and no buddy voice notes for the
-- days left. This ends DEC-23's early-exit charge.
--
-- The rest of cancelling stays: access to the end of what they paid for, no more card payments, no refund for leaving
-- early, and an unpaid renewal is settled first. Charges already recorded are left exactly as they are, and an admin can
-- still collect or waive them. No row is changed here.

-- The Supabase CLI runs every update in one session, so a helper left by an earlier one is still here: clear it before and after.
drop function if exists pg_temp.patch(regprocedure, text, text);
drop function if exists pg_temp.patch(regprocedure, text, text, integer);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) <> length(p_old) then
    raise exception 'NO-EXIT-CHARGE: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

select pg_temp.patch('private.exit_quote(uuid, uuid)',
$o$  -- PLANS-01 (Muheez, 18 Dec: option B): no early-exit charge on a 3, 6 or 12-month plan. She keeps access to the end
  -- of what she paid for, and nothing is refunded. Monthly keeps DEC-23's charge unchanged.
  if v_months > 1 and not v_trial then
    v_fee := 0;
  end if;
$o$,
$n$  -- NO-EXIT-CHARGE (Muheez, 22 Dec): leaving costs nothing on any plan. They keep access to the end of what they paid
  -- for, and nothing is refunded. The app checks the amount is 0 before it cancels.
  v_fee := 0;
$n$);
select pg_temp.patch('private.exit_quote(uuid, uuid)',
  $o$'voice_notes', case when v_months > 1 then 0 else v_days end,$o$,
  $n$'voice_notes', 0,$n$);

drop function if exists pg_temp.patch(regprocedure, text, text);
