#!/usr/bin/env bash
# G-05b: two buyers, one item left, in two real sessions. One order goes in and the other is told it has sold out; the
# stock ends at 0, never below. The bags list the two items in opposite orders, so a deadlock would show here too. Local
# disposable database only: commits synthetic rows with fresh ids, and leaves the store's switch as it was.
set -uo pipefail
db=${MT_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
was=$(run -c "select enabled from public.platform_flags where key = 'merch_store'"); tries=${G05B_TRIES:-3}; bad=0
run -c "update public.platform_flags set enabled = true where key = 'merch_store'"
back() { run -c "update public.platform_flags set enabled = '$was' where key = 'merch_store'"; }
trap back EXIT
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); P="$r-0000-4000-8000-0000000000a1"; Q="$r-0000-4000-8000-0000000000a2"; V="$r-0000-4000-8000-0000000000b1"; W="$r-0000-4000-8000-0000000000b2"; D="$r-0000-4000-8000-0000000000d1"
  run -1 >/dev/null <<SQL
insert into public.store_products (id, space_id, slug, name, type, price_kobo, shown) select x.id, s.id, x.slug, 'Race', 'tote', 800000, true from public.spaces s, (values ('$P'::uuid, 'race-$r-p'), ('$Q'::uuid, 'race-$r-q')) x(id, slug) where s.slug = 'wmt';
insert into public.store_variants (id, product_id, colour, hex, stock) values ('$V', '$P', 'Ivory', '#efe6d3', 1), ('$W', '$Q', 'Ivory', '#efe6d3', 1);
insert into public.store_delivery (id, space_id, name, price_kobo, needs_address) select '$D', id, 'Pick up', 0, false from public.spaces where slug = 'wmt';
SQL
  line() { echo "{\"product_id\":\"$1\",\"variant_ids\":[\"$2\"],\"quantity\":1}"; }
  buy() { # $1 bag, $2 hold seconds, $3 name
    run <<SQL
begin;
select set_config('application_name', 'g05b-$r-$3', true) is null;
select 'bought: ' || (public.begin_store_order('$1', '$D', '{"name":"Sample Buyer","email":"$r-$3@example.test","phone":"0800 000 0000"}', '$r-$3') ->> 'order_code');
select pg_sleep($2);
commit;
SQL
  }
  o=$(mktemp); buy "[$(line "$P" "$V"),$(line "$Q" "$W")]" 2 first > "$o" 2>&1 & p=$!
  for j in $(seq 1 80); do
    [ "$(run -c "select exists(select from pg_stat_activity where application_name = 'g05b-$r-first' and wait_event = 'PgSleep')")" = t ] && break
    sleep .1
  done
  two=$(buy "[$(line "$Q" "$W"),$(line "$P" "$V")]" 0 second 2>&1); wait $p
  left=$(run -c "select string_agg(stock::text, ',') from public.store_variants where id in ('$V', '$W')")
  echo "# run $i: first: $(grep -oE 'bought|ERROR:.*' "$o" | head -1); second: $(grep -oE 'bought|ERROR:.*' <<<"$two" | head -1); left: $left"
  if [ "$left" != "0,0" ] || ! grep -q bought "$o" || ! grep -q sold_out <<<"$two"; then bad=$((bad+1)); fi
  rm -f "$o"
done
echo "1..1"
if [ $bad -eq 0 ]; then echo "ok 1 - G-05b: two buyers, one item left: one gets it, the other is told it has sold out, in $tries of $tries runs"
else echo "not ok 1 - G-05b: in $bad of $tries runs the last item wasn't sold exactly once"; exit 1; fi
