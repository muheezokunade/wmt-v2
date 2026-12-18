-- G-05 (#27, Muheez's decisions of 17 Dec): the coin shop. Members spend coins they've earned on rewards; the
-- owner and admins manage the rewards and answer each request. Off for every Space until the platform flag
-- `coin_shop` is turned on, and then only where the Space's own shop module is on (space_settings.module_shop).
--   * Coins are never sold, and there are no draws: the only way in is an earned coin, the only way out a reward.
--   * Asking takes the coins and one from the stock, at once. A decline or a cancel gives both back, as a new row
--     in the coin ledger. Coins can't go below zero: the same lock as a bail-out (F-04).
--   * One redemption a member a calendar month, in her own time zone. One that was declined or cancelled doesn't count.
--   * A reward can need a belt. It's the belt she has reached, which is never taken away (G-04).
--   * Not while something she owes is past its deadline, as with sending coins.
--   * Nobody answers their own request.
--   * While it's off nobody can redeem or change a reward. A request already made can still be answered or cancelled,
--     so nobody who has paid in coins is left waiting.
--   * How to get the item to her is seen by her, the owner and admins, and is wiped once the request is over.
-- No rewards are created here: names, prices and stock are Muheez's.

-- One more allowed name on both flag tables, off, keeping whatever is already allowed. A migration that retypes
-- the whole list wipes out any flag merged after it was written.
create or replace function private.allow_feature_flag(p_key text, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare v_keys text[]; v_list text;
begin
  if p_key !~ '^[a-z][a-z0-9_]{2,40}$' then raise exception 'bad flag name %', p_key; end if;
  select array_agg(m[1] order by m[1]) into v_keys
    from pg_catalog.pg_constraint c, regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conname = 'platform_flags_key_check' and c.conrelid = 'public.platform_flags'::regclass;
  if v_keys is null then raise exception 'platform_flags_key_check was not found'; end if;
  if not p_key = any (v_keys) then v_keys := v_keys || p_key; end if;
  select string_agg(quote_literal(k), ', ' order by k) into v_list from unnest(v_keys) k;
  execute 'alter table public.platform_flags drop constraint platform_flags_key_check, add constraint platform_flags_key_check check (key in (' || v_list || '))';
  execute 'alter table public.feature_flags drop constraint feature_flags_key_check, add constraint feature_flags_key_check check (key in (' || v_list || '))';
  insert into public.platform_flags (key, enabled, reason) values (p_key, false, p_reason) on conflict (key) do nothing;
end;
$$;
revoke execute on function private.allow_feature_flag(text, text) from public, anon, authenticated, service_role;
select private.allow_feature_flag('coin_shop', 'G-05: off until Muheez sets the rewards and opens the shop');

create table public.shop_rewards (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 400),
  coins       integer not null check (coins between 1 and 1000000),
  min_rank    smallint not null default 0 check (min_rank between 0 and 5),       -- private.belt_lines()
  stock       integer not null default 0 check (stock between 0 and 100000),      -- left to give
  options     text[] not null default '{}' check (cardinality(options) <= 12),    -- sizes or colours; empty: none to pick
  physical    boolean not null default true,                                      -- needs getting to her
  shown       boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, space_id)
);
create index shop_rewards_space_idx on public.shop_rewards (space_id, coins);

create table public.shop_redemptions (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references public.spaces (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  reward_id    uuid not null,
  reward_name  text not null,                -- as it was when she asked
  coins        integer not null check (coins > 0),
  option       text,
  delivery     text check (char_length(delivery) <= 300),
  month        date not null check (extract(day from month) = 1),
  status       text not null default 'requested' check (status in ('requested', 'approved', 'handed_over', 'declined', 'cancelled')),
  note         text check (char_length(note) <= 300),
  decided_by   uuid references public.profiles (id) on delete set null,
  requested_at timestamptz not null default now(),
  decided_at   timestamptz,
  closed_at    timestamptz,
  foreign key (reward_id, space_id) references public.shop_rewards (id, space_id) on delete cascade,
  constraint shop_redemptions_delivery_wiped check (delivery is null or status in ('requested', 'approved'))
);
create unique index shop_redemptions_one_a_month on public.shop_redemptions (space_id, user_id, month)
  where status in ('requested', 'approved', 'handed_over');
create index shop_redemptions_queue_idx on public.shop_redemptions (space_id, status, requested_at);
create index shop_redemptions_user_idx on public.shop_redemptions (user_id, requested_at desc);

alter table public.shop_rewards enable row level security;
alter table public.shop_redemptions enable row level security;
revoke all on public.shop_rewards, public.shop_redemptions from public, anon, authenticated;
grant select on public.shop_rewards, public.shop_redemptions to authenticated;
-- Members see rewards through coin_shop(), which leaves out the hidden ones.
create policy shop_rewards_select on public.shop_rewards for select to authenticated
  using (private.has_role(space_id, '{owner,admin}'));
create policy shop_redemptions_select on public.shop_redemptions for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));

create function private.coin_shop_open(p_space uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.feature_enabled('coin_shop', p_space)
     and coalesce((select module_shop from public.space_settings where space_id = p_space), false)
$$;
revoke execute on function private.coin_shop_open(uuid) from public, anon, authenticated;

create function private.shop_month(p_space uuid, p_user uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select date_trunc('month', private.rules_now() at time zone private.member_time_zone(p_space, p_user))::date
$$;
revoke execute on function private.shop_month(uuid, uuid) from public, anon, authenticated;

-- Everything the member's shop screen shows. While the shop is off it says so and nothing else.
create function public.coin_shop(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_month date;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not private.coin_shop_open(p_space) then return jsonb_build_object('open', false); end if;
  v_month := private.shop_month(p_space, v_user);
  return jsonb_build_object(
    'open', true,
    'coins', coalesce((select coins from public.member_stats where space_id = p_space and user_id = v_user), 0),
    'rank', coalesce((select max(rank) from public.member_belts where space_id = p_space and user_id = v_user), 0),
    'overdue', exists (select 1 from private.overdue_items(p_space, v_user, private.rules_now())),
    'used_this_month', exists (select 1 from public.shop_redemptions where space_id = p_space and user_id = v_user
                                and month = v_month and status in ('requested', 'approved', 'handed_over')),
    'next_month', (v_month + interval '1 month')::date,
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'description', r.description, 'coins', r.coins,
                                  'min_rank', r.min_rank, 'stock', r.stock, 'options', to_jsonb(r.options), 'physical', r.physical) order by r.coins, r.name)
                           from public.shop_rewards r where r.space_id = p_space and r.shown), '[]'::jsonb),
    'mine', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'reward_name', m.reward_name, 'coins', m.coins, 'option', m.option,
                               'delivery', m.delivery, 'status', m.status, 'note', m.note, 'requested_at', m.requested_at) order by m.requested_at desc)
                        from (select * from public.shop_redemptions where space_id = p_space and user_id = v_user
                               order by requested_at desc limit 50) m), '[]'::jsonb));
end;
$$;

-- p_coins is the price she was shown: if it changed since, she's asked again rather than charged more.
create function public.redeem_reward(p_reward uuid, p_coins integer, p_option text default null, p_delivery text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_option text := nullif(btrim(coalesce(p_option, '')), '');
  v_delivery text := nullif(btrim(coalesce(p_delivery, '')), '');
  r public.shop_rewards;
  v_balance integer;
  v_month date;
  v_id uuid;
  o record;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- The reward, then her balance: the order a decline and a cancel take them in too.
  select * into r from public.shop_rewards where id = p_reward for update;
  if r.id is null or not private.is_member(r.space_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not private.coin_shop_open(r.space_id) then perform private.feature_refuse('coin_shop'); end if;
  if not r.shown then raise exception 'not_found' using errcode = 'P0002'; end if;
  if r.coins is distinct from p_coins then raise exception 'price_changed' using errcode = '22023'; end if;
  if r.stock < 1 then raise exception 'sold_out' using errcode = '22023'; end if;
  if cardinality(r.options) > 0 and (v_option is null or not v_option = any (r.options)) then
    raise exception 'option_required' using errcode = '22023';
  end if;
  if r.physical and v_delivery is null then raise exception 'delivery_required' using errcode = '22023'; end if;
  if char_length(v_delivery) > 300 then raise exception 'delivery_too_long' using errcode = '22023'; end if;
  if r.min_rank > coalesce((select max(rank) from public.member_belts where space_id = r.space_id and user_id = v_user), 0) then
    raise exception 'belt_needed' using errcode = '22023';
  end if;
  if exists (select 1 from private.overdue_items(r.space_id, v_user, v_now)) then raise exception 'something_overdue' using errcode = '22023'; end if;

  v_balance := private.lock_coin_balance(r.space_id, v_user);
  v_month := private.shop_month(r.space_id, v_user);
  if exists (select 1 from public.shop_redemptions where space_id = r.space_id and user_id = v_user and month = v_month
              and status in ('requested', 'approved', 'handed_over')) then
    raise exception 'one_a_month' using errcode = '22023';
  end if;
  if v_balance < r.coins then raise exception 'not_enough_coins' using errcode = '22023'; end if;

  insert into public.shop_redemptions (space_id, user_id, reward_id, reward_name, coins, option, delivery, month, requested_at)
  values (r.space_id, v_user, r.id, r.name, r.coins, case when cardinality(r.options) > 0 then v_option end,
          case when r.physical then v_delivery end, v_month, v_now)
  returning id into v_id;
  update public.shop_rewards set stock = stock - 1, updated_at = now() where id = r.id;
  perform private.settle('coin_ledger', r.space_id, v_user, 'shop:' || v_id, -r.coins, left('Coin shop: ' || r.name, 100),
                         (v_now at time zone private.member_time_zone(r.space_id, v_user))::date);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_user, 'shop.requested', 'shop_redemptions', v_id, jsonb_build_object('reward_id', r.id, 'coins', r.coins));
  for o in select m.user_id from public.memberships m
            where m.space_id = r.space_id and m.role in ('owner', 'admin') and m.status = 'active' and m.user_id <> v_user loop
    perform private.queue_notification(r.space_id, o.user_id, 'system',
      left(coalesce((select first_name from public.profiles where id = v_user), 'A member') || ' asked for a reward', 80),
      left(r.name || ', for ' || r.coins || ' coins.', 200), '/admin/shop', 'shop:' || v_id);
  end loop;
  return v_id;
end;
$$;

-- Declined or cancelled: the coins and the item go back, and her delivery note is wiped.
create function private.undo_redemption(p_row public.shop_redemptions, p_status text, p_by uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.lock_coin_balance(p_row.space_id, p_row.user_id);
  update public.shop_redemptions set status = p_status, delivery = null, note = p_note, decided_by = p_by,
         decided_at = private.rules_now(), closed_at = private.rules_now()
   where id = p_row.id;
  update public.shop_rewards set stock = stock + 1, updated_at = now() where id = p_row.reward_id;
  perform private.settle('coin_ledger', p_row.space_id, p_row.user_id, 'shop:' || p_row.id, 0, left('Coin shop, returned: ' || p_row.reward_name, 85),
                         (private.rules_now() at time zone private.member_time_zone(p_row.space_id, p_row.user_id))::date);
end;
$$;
revoke execute on function private.undo_redemption(public.shop_redemptions, text, uuid, text) from public, anon, authenticated;

-- She changes her mind, before anyone has answered.
create function public.cancel_redemption(p_redemption uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_row public.shop_redemptions;
begin
  select * into v_row from public.shop_redemptions where id = p_redemption and user_id = v_user;
  if v_row.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform 1 from public.shop_rewards where id = v_row.reward_id for update;
  select * into v_row from public.shop_redemptions where id = p_redemption for update;
  if v_row.status <> 'requested' then raise exception 'already_answered' using errcode = '22023'; end if;
  perform private.undo_redemption(v_row, 'cancelled', null, null);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_row.space_id, v_user, 'shop.cancelled', 'shop_redemptions', v_row.id, jsonb_build_object('coins', v_row.coins));
end;
$$;

-- The owner or an admin: approve, decline (with a reason), or handed over. Still works while the shop is
-- closed, so nobody who has already paid is left waiting.
create function public.decide_redemption(p_redemption uuid, p_action text, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_row public.shop_redemptions;
begin
  select * into v_row from public.shop_redemptions where id = p_redemption;
  if v_row.id is null or not private.has_role(v_row.space_id, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_row.user_id = v_user then raise exception 'your_own' using errcode = '42501'; end if;
  if char_length(v_note) > 300 then raise exception 'note_too_long' using errcode = '22023'; end if;
  perform 1 from public.shop_rewards where id = v_row.reward_id for update;
  select * into v_row from public.shop_redemptions where id = p_redemption for update;

  if p_action = 'approve' then
    if v_row.status <> 'requested' then raise exception 'already_answered' using errcode = '22023'; end if;
    update public.shop_redemptions set status = 'approved', note = v_note, decided_by = v_user, decided_at = private.rules_now() where id = v_row.id;
    perform private.queue_notification(v_row.space_id, v_row.user_id, 'system', 'Your reward is approved',
      left(v_row.reward_name || '.' || coalesce(' ' || v_note, ''), 200), '/you/shop', 'shop-approved:' || v_row.id);
  elsif p_action = 'decline' then
    if v_row.status not in ('requested', 'approved') then raise exception 'already_answered' using errcode = '22023'; end if;
    if v_note is null then raise exception 'note_required' using errcode = '22023'; end if;
    perform private.undo_redemption(v_row, 'declined', v_user, v_note);
    perform private.queue_notification(v_row.space_id, v_row.user_id, 'system', 'Your reward wasn''t approved',
      left('Your ' || v_row.coins || ' coins are back. ' || v_note, 200), '/you/shop', 'shop-declined:' || v_row.id);
  elsif p_action = 'handed_over' then
    if v_row.status <> 'approved' then raise exception 'not_approved' using errcode = '22023'; end if;
    update public.shop_redemptions set status = 'handed_over', delivery = null, closed_at = private.rules_now() where id = v_row.id;
  else
    raise exception 'invalid_action' using errcode = '22023';
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_row.space_id, v_user, 'shop.' || case p_action when 'approve' then 'approved' when 'decline' then 'declined' else 'handed_over' end,
          'shop_redemptions', v_row.id, jsonb_build_object('coins', v_row.coins, 'note', v_note));
  return (select status from public.shop_redemptions where id = v_row.id);
end;
$$;

-- Add a reward (p_id null) or change one. p_stock_was is the stock the form was opened with: if somebody redeemed
-- one meanwhile, the save is refused, so a stale form can't put stock back that has gone.
create function public.save_shop_reward(p_space uuid, p_id uuid, p_name text, p_description text, p_coins integer, p_min_rank integer,
                                        p_stock integer, p_stock_was integer, p_options text[], p_physical boolean, p_shown boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_options text[] := coalesce((select array_agg(distinct btrim(o)) from unnest(p_options) o where btrim(o) <> ''), '{}');
  v_old public.shop_rewards;
  v_id uuid;
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- To get rewards ready before members see them: switch the shop on, and leave the Space's own shop module off.
  if not public.feature_enabled('coin_shop', p_space) then perform private.feature_refuse('coin_shop'); end if;
  -- In the order they were typed, each once.
  v_options := array(select o from unnest(v_options) o order by array_position(array(select btrim(x) from unnest(p_options) x), o));
  if exists (select 1 from unnest(v_options) o where char_length(o) > 30) then raise exception 'option_too_long' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.shop_rewards (space_id, name, description, coins, min_rank, stock, options, physical, shown)
    values (p_space, btrim(p_name), btrim(coalesce(p_description, '')), p_coins, p_min_rank, p_stock, v_options, p_physical, p_shown)
    returning id into v_id;
  else
    select * into v_old from public.shop_rewards where id = p_id and space_id = p_space for update;
    if v_old.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
    if v_old.stock is distinct from p_stock_was then raise exception 'stock_changed' using errcode = '22023'; end if;
    update public.shop_rewards set name = btrim(p_name), description = btrim(coalesce(p_description, '')), coins = p_coins, min_rank = p_min_rank,
           stock = p_stock, options = v_options, physical = p_physical, shown = p_shown, updated_at = now()
     where id = p_id;
    v_id := p_id;
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, case when p_id is null then 'shop.reward_added' else 'shop.reward_changed' end, 'shop_rewards', v_id,
          jsonb_build_object('coins', p_coins, 'stock', p_stock, 'shown', p_shown, 'coins_before', v_old.coins, 'stock_before', v_old.stock));
  return v_id;
end;
$$;

revoke execute on function public.coin_shop(uuid), public.redeem_reward(uuid, integer, text, text), public.cancel_redemption(uuid),
  public.decide_redemption(uuid, text, text),
  public.save_shop_reward(uuid, uuid, text, text, integer, integer, integer, integer, text[], boolean, boolean) from public, anon;
grant execute on function public.coin_shop(uuid), public.redeem_reward(uuid, integer, text, text), public.cancel_redemption(uuid),
  public.decide_redemption(uuid, text, text),
  public.save_shop_reward(uuid, uuid, text, text, integer, integer, integer, integer, text[], boolean, boolean) to authenticated;

-- Download my data: her redemptions too. One line added to the function as it stands when this runs.
do $$
declare
  v_old text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  v_new text := replace(v_old, '(''problem_reports'',', '(''shop_redemptions'',      ''user_id = $1''),           -- G-05: the coin shop' || chr(10) || '      (''problem_reports'',');
begin
  if v_new = v_old then raise exception 'export_my_data has changed: add shop_redemptions to it by hand'; end if;
  execute v_new;
end $$;
