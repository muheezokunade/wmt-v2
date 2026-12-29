#!/bin/bash
# walk.sh <moment> <utc-now> : the owner's admin pages on the snapshot awk_<moment>, at 390 and 1280. Made-up data only.
set -u
m=$1; now=$2
db=awk_$m
psql -h /tmp -p 55462 -U postgres -X -q -d postgres -c "alter database $db set wmt.test_now = '$now'"
sed "s#/walk2?#/$db?#" /tmp/pgrst/walk2.conf > /tmp/awk/pgrst-$m.conf
/tmp/pgrst/postgrest /tmp/awk/pgrst-$m.conf > /tmp/awk/pgrst-$m.log 2>&1 &
pp=$!
for i in $(seq 1 20); do curl -s -o /dev/null http://127.0.0.1:54398/ && break; sleep 0.5; done
STEPS=${STEPS:-'[{"name":"home","path":"/admin","chars":4000},{"name":"members","path":"/admin/members","chars":8000},{"name":"missed","path":"/admin/missed-days","chars":8000},{"name":"late","path":"/admin/missed-days/late","chars":3000},{"name":"payments","path":"/admin/payments","chars":5000},{"name":"requests","path":"/admin/requests","chars":3000},{"name":"families","path":"/admin/families","chars":3000}]'}
for w in 390 1280; do
  mkdir -p /tmp/awk/shots/$m-$w
  UID_=aa0d0000-0000-4000-8000-000000000001 EMAIL=admin-wkd-001@example.test SID=2e800b7d-53cf-52a5-857d-f4a63c378215 AAL=aal2 \
    WIDTH=$w NOW="$now" OUT=/tmp/awk/shots/$m-$w node /tmp/awk/walk3.mjs "$STEPS" > /tmp/awk/text-$m-$w.txt 2>&1
done
kill $pp
