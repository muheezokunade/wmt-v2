-- private.action_after(p_before jsonb, p jsonb)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222000000_action_requests.sql
--   20270222690000_big_numbers.sql

CREATE OR REPLACE FUNCTION private.action_after(p_before jsonb, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v jsonb := p_before || coalesce(p, '{}'::jsonb);
  v_title text := btrim(coalesce(v ->> 'title', ''));
  v_schedule text := coalesce(v ->> 'schedule', 'daily');
  v_days smallint[];
  v_anchor text := coalesce(v ->> 'anchor', 'any_time');
  v_time time;
  v_amount integer;
begin
  if char_length(v_title) not between 2 and 120 then raise exception 'bad_change' using errcode = '22023', detail = 'title'; end if;
  if v_schedule not in ('daily', 'weekdays', 'days') then raise exception 'bad_change' using errcode = '22023', detail = 'schedule'; end if;
  if v_schedule = 'days' then
    if jsonb_typeof(v -> 'days') <> 'array' then raise exception 'bad_change' using errcode = '22023', detail = 'days'; end if;
    select array_agg(distinct d::smallint order by d::smallint) into v_days from jsonb_array_elements_text(v -> 'days') d;
    if coalesce(cardinality(v_days), 0) = 0 or not v_days <@ array[0,1,2,3,4,5,6]::smallint[] then
      raise exception 'bad_change' using errcode = '22023', detail = 'days';
    end if;
  end if;
  if not exists (select 1 from unnest(enum_range(null::public.time_anchor)) a where a::text = v_anchor) then
    raise exception 'bad_change' using errcode = '22023', detail = 'anchor';
  end if;
  if v_anchor = 'at_time' then
    v_time := nullif(v ->> 'at_time', '')::time;
    if v_time is null then raise exception 'bad_change' using errcode = '22023', detail = 'at_time'; end if;
  end if;
  if jsonb_typeof(v -> 'must') is distinct from 'boolean' then raise exception 'bad_change' using errcode = '22023', detail = 'must'; end if;
  v_amount := (v ->> 'amount')::numeric::integer;
  if v_amount is null or v_amount not between 1 and 1000000 or (v ->> 'amount')::numeric <> v_amount then
    raise exception 'bad_change' using errcode = '22023', detail = 'amount';
  end if;
  return jsonb_build_object(
    'title', v_title, 'schedule', v_schedule, 'days', coalesce(to_jsonb(v_days), 'null'::jsonb),
    'anchor', v_anchor, 'at_time', to_char(v_time, 'HH24:MI'), 'must', (v ->> 'must')::boolean, 'amount', v_amount,
    'target', private.action_target(v ->> 'target'));
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
    raise exception 'bad_change' using errcode = '22023';
end;
$function$;
