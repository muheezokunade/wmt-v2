"""Delete my account, start to finish, on staging, with people this script makes up. STAGING OR A LOCAL DATABASE ONLY.

It makes a group with four people: a paying member with something in every corner of the app, one in the free trial, the
group's only owner, and a buddy who never asks. The first three ask as the app does, and the production code
(production.py) deletes them. Every other row in the database is compared before and after. At the end it removes what it
made. It prints counts only.
"""
import os
import re
import subprocess
import sys
import uuid
from collections import Counter

from production import KEY, process, why

PRODUCTION = 'hnrqxljywcecfucvtyrh'
BUCKET = 'wmt-v2-files-staging/'
RUN = uuid.uuid4().hex[:8]
NAMES = ('payer', 'trial', 'owner', 'buddy')
P = {name: str(uuid.uuid4()) for name in NAMES}
SPACE, FAMILY = str(uuid.uuid4()), str(uuid.uuid4())
MADE_UP = '|'.join([*P.values(), SPACE, f'delete-proof-{RUN}'])
# Written by the clock, whoever is there: the scheduled jobs' own records.
CLOCK = re.compile(r'^private\.(job_runs|job_expectations|day_close_queue|day_lock_marks|producer_progress|payment_sweep_leases|rate_limit_hits)$')


def email(name):
    return f'delete-proof-{RUN}-{name}@example.test'


def run(db, query, args=()):
    with db, db.cursor() as cur:
        cur.execute(query, args)
        return cur.fetchall() if cur.description else []


def one(db, query, args=()):
    return run(db, query, args)[0][0]


def everyone_else(db):
    """Per table, a fingerprint of every row that isn't one of ours."""
    out = {}
    with db, db.cursor() as cur:
        cur.execute("""select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
                        where c.relkind = 'r' and (n.nspname in ('public', 'private', 'migration') or (n.nspname = 'auth' and c.relname in ('users', 'identities')))
                          and has_table_privilege(c.oid, 'select') order by 1""")
        for (table,) in cur.fetchall():
            cur.execute(f'select md5(t::text) from {table} t where t::text !~ %s', (MADE_UP,))
            out[table] = Counter(row[0] for row in cur.fetchall())
    return out


def moved(before, after):
    return {t: (sum((before[t] - after[t]).values()), sum((after[t] - before[t]).values()))
            for t in before if before[t] != after[t] and not CLOCK.match(t)}


def storage(method, key):
    """One made-up file in staging's bucket. The status only: the command holds the key."""
    env = os.environ
    extra = {'PUT': ['--data-binary', 'test'], 'GET': []}.get(method, [])
    done = subprocess.run(['curl', '-s', '--max-time', '20', '-o', '/dev/null', '-w', '%{http_code}', '-X', method, *extra,
                           '--aws-sigv4', 'aws:amz:auto:s3', '--user', env['R2_ACCESS_KEY_ID'] + ':' + env['R2_SECRET_ACCESS_KEY'],
                           f"https://{env['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com/{BUCKET}{key}"],
                          capture_output=True, check=False, text=True, env={'PATH': env['PATH']})
    return done.stdout


def make_people(db):
    with db, db.cursor() as cur:
        def new(query, args=()):
            cur.execute(query + ' returning id', args)
            return cur.fetchone()[0]

        for name, user in P.items():
            cur.execute('insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())', (user, email(name)))
        cur.execute('insert into public.spaces (id, slug, name) values (%s, %s, %s)', (SPACE, f'delete-proof-{RUN}', f'Delete proof {RUN}'))
        cur.execute('insert into public.space_settings (space_id) values (%s) on conflict do nothing', (SPACE,))
        for name, user in P.items():
            cur.execute('insert into public.memberships (space_id, user_id, role) values (%s, %s, %s)', (SPACE, user, 'owner' if name == 'owner' else 'member'))
        cur.execute("insert into public.buddy_families (id, space_id, name) values (%s, %s, 'Delete proof family')", (FAMILY, SPACE))
        for name in ('payer', 'buddy'):
            cur.execute('insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (%s, %s, %s, current_date)', (SPACE, FAMILY, P[name]))
        cur.execute('insert into public.buddy_pairs (space_id, family_id, member_a, member_b, started_on) values (%s, %s, %s, %s, current_date)',
                    (SPACE, FAMILY, *sorted((P['payer'], P['buddy']))))
        plan = new("insert into public.member_plans (space_id, name, amount_kobo) values (%s, 'Delete proof', 500000)", (SPACE,))
        for name in ('payer', 'buddy'):
            who = P[name]
            note = new("insert into public.files (space_id, owner_id, kind, mime, size_bytes, duration_seconds) values (%s, %s, 'buddy_note', 'audio/webm', 4, 1)", (SPACE, who))
            cur.execute("insert into public.family_posts (space_id, family_id, author_id, kind, body) values (%s, %s, %s, 'text', 'Salaam')", (SPACE, FAMILY, who))
            cur.execute("insert into public.family_posts (space_id, family_id, author_id, kind, body, voice_file_id) values (%s, %s, %s, 'text', '', %s)", (SPACE, FAMILY, who, note))
            cur.execute("insert into public.community_posts (id, space_id, author_id, kind, body, anonymous) values (gen_random_uuid(), %s, %s, 'wins', 'Sample', false)", (SPACE, who))
            goal = new("insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit) values (%s, %s, date_trunc('month', current_date), (enum_range(null::public.pillar))[1], 'Read more', 30, 'pages')", (SPACE, who))
            cur.execute("insert into public.tasks (space_id, owner_id, goal_id, title, effective_from) values (%s, %s, %s, 'Read a page', current_date)", (SPACE, who, goal))
            cur.execute('insert into public.journal_entries (space_id, user_id, day, mood, gratitude, client_id) values (%s, %s, current_date, 3, %s, gen_random_uuid())', (SPACE, who, 'Sample'))
            cur.execute("insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, push_status, email_status) values (%s, %s, 'system', 'Sample', 'Sample', %s, 'off', 'off')", (SPACE, who, f'delete-proof-{RUN}-{name}'))
            cur.execute("insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus) values (%s, '2027', 'Sample', %s, '+2348000000001', array['Study'])", (SPACE, email(name)))
            customer = new('insert into public.billing_customers (space_id, user_id, email) values (%s, %s, %s)', (SPACE, who, email(name)))
            card = new("insert into public.payment_methods (space_id, customer_id, authorization_code, reusable, is_default, last4) values (%s, %s, %s, true, true, '0000')", (SPACE, customer, f'delete-proof-{RUN}-{name}'))
            sub = new("""insert into public.subscriptions (space_id, user_id, plan_id, payment_method_id, status, current_period_start, current_period_end, next_charge_at)
                         values (%s, %s, %s, %s, 'active', now(), now() + interval '30 days', now() + interval '30 days')""", (SPACE, who, plan, card))
            bill = new("insert into public.invoices (space_id, user_id, subscription_id, amount_kobo, status, paid_at) values (%s, %s, %s, 500000, 'paid', now())", (SPACE, who, sub))
            cur.execute("insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, status, payment_method_id, paid_at, verified_at) values (%s, %s, %s, %s, 500000, 'success', %s, now(), now())",
                        (SPACE, who, bill, f'delete-proof-{RUN}-{name}', card))
        cur.execute("insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at) values (%s, %s, %s, 'trialing', now() + interval '7 days')", (SPACE, P['trial'], plan))


def ask(db, name):
    """As the app does: the member's own request, through the same function."""
    with db, db.cursor() as cur:
        cur.execute("select set_config('request.jwt.claims', json_build_object('sub', %s::text, 'role', 'authenticated')::text, true)", (P[name],))
        cur.execute('set local role authenticated')
        cur.execute('select public.request_account_deletion()')


def rows_of(db, name):
    """Rows, outside the audit log, that still name this person."""
    total = 0
    with db, db.cursor() as cur:
        cur.execute("""select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
                        where c.relkind = 'r' and n.nspname in ('public', 'private') and c.relname <> 'audit_log' order by 1""")
        for (table,) in cur.fetchall():
            cur.execute(f'select count(*) from {table} t where t::text ~ %s', (P[name] + '|' + email(name),))
            total += cur.fetchone()[0]
    return total


def tidy(db, remove):
    """Takes away what this run made: the last two people, the kept payment records and the group."""
    for name in NAMES:
        run(db, 'update public.profiles set deletion_requested_at = coalesce(deletion_requested_at, now()) where id = %s', (P[name],))
        for file_id, key in run(db, 'select id, r2_key from private.account_files(%s)', (P[name],)):
            remove(key)
            run(db, 'select private.forget_file(%s)', (file_id,))
        run(db, 'select private.delete_account(%s)', (P[name],))
    with db, db.cursor() as cur:
        for table in ('website_registrations', 'payments', 'invoices', 'subscriptions'):
            cur.execute(f'delete from public.{table} where space_id = %s', (SPACE,))
        cur.execute('delete from public.spaces where id = %s', (SPACE,))


def main(db, put, remove, there):
    if one(db, 'select count(*) from public.profiles where deletion_requested_at is not null'):
        print('Someone else is waiting to be deleted here, so nothing was started.')
        return 1
    ok = True

    def check(what, good):
        nonlocal ok
        ok = ok and good
        print('ok  ' if good else 'NOT ', what)

    signups = one(db, "select to_regprocedure('private.delete_sign_ups(uuid)') is not null")
    stops = one(db, "select to_regprocedure('private.stop_payments_for_deletion(uuid)') is not null")
    print(f"The two updates in #811: {'both here' if signups and stops else 'not here yet'}")
    try:
        make_people(db)
        keys = {n: [k for _, k in run(db, 'select id, r2_key from private.account_files(%s)', (P[n],))] for n in NAMES}
        for key in keys['payer'] + keys['buddy']:
            if not KEY.fullmatch(key):
                raise ValueError('Unexpected file name')
            put(key)
        others, buddy = everyone_else(db), rows_of(db, 'buddy')
        print(f"Made up 4 people. Everyone else: {sum(sum(c.values()) for c in others.values())} rows in {len(others)} tables. "
              f"The paying member has {rows_of(db, 'payer')} rows, the buddy {buddy}.")
        for name in ('payer', 'trial', 'owner'):
            ask(db, name)
        if stops:
            check('asking ends the memberships and switches the card off at once', one(db, """select
                not exists (select 1 from public.subscriptions where user_id = any (%s::uuid[]) and status <> 'ended')
                and not exists (select 1 from public.payment_methods m join public.billing_customers c on c.id = m.customer_id where c.user_id = %s and m.disabled_at is null)""",
                ([P['payer'], P['trial']], P['payer'])))
        off = process(db, False, remove, 20)
        check('switched off, it counts 3 and deletes nobody', (off['waiting'], off['deleted']) == (3, 0))
        night = process(db, True, remove, 20)
        print(f"Switched on: waiting {night['waiting']}, deleted {night['deleted']}, held {night['held']}, failed {night['failed']}", *sorted(set(night['reasons'])))
        check('2 deleted, the only owner held, none failed', (night['deleted'], night['held'], night['failed']) == (2, 1, 0))
        check('both sign-ins are gone', one(db, 'select count(*) from auth.users where id = any (%s::uuid[])', ([P['payer'], P['trial']],)) == 0)
        left = rows_of(db, 'payer') + rows_of(db, 'trial')
        check(f'rows that still name them: {left}' + ('' if signups else ' (the 2027 sign-up stays until #811)'), left == (0 if signups else 1))
        check('their voice note is gone from storage, the buddy\'s is there', not any(map(there, keys['payer'])) and all(map(there, keys['buddy'])))
        kept = run(db, """select (select count(*) from public.payments where space_id = %(s)s and user_id is null), (select count(*) from public.invoices where space_id = %(s)s and user_id is null),
                                 (select count(*) from public.subscriptions where space_id = %(s)s and user_id is null and status = 'ended')""", {'s': SPACE})[0]
        check(f'kept without the person: {kept[0]} payment, {kept[1]} invoice, {kept[2]} memberships', kept == (1, 1, 2))
        check('one audit line each', one(db, "select count(*) from public.audit_log where action = 'account.deleted' and target_id = any (%s::uuid[])", ([P['payer'], P['trial']],)) == 2)
        # The pair with the person who left goes; everything else of the buddy's stays.
        now = rows_of(db, 'buddy')
        check(f'the buddy keeps their rows: {buddy} before, {now} after (their pair has gone)', now == buddy - 1)
        changed = moved(others, everyone_else(db))
        check('nobody else\'s rows moved', not changed)
        for table, (gone, fresh) in changed.items():
            print(f'     {table}: {gone} rows gone or changed, {fresh} new or changed')
    finally:
        db.rollback()
        tidy(db, remove)
        left = one(db, 'select count(*) from auth.users where id = any (%s::uuid[])', (list(P.values()),)) + one(db, 'select count(*) from public.spaces where id = %s', (SPACE,))
        check('everything this run made is taken away', left == 0)
    print('PASSED' if ok else 'FAILED')
    return 0 if ok else 1


if __name__ == '__main__':
    env = os.environ
    try:
        local = env.get('REHEARSE_DB')
        if not local and (not env.get('PROJECT_REF') or env['PROJECT_REF'] == PRODUCTION):
            raise ValueError('Staging only')
        if local and not re.search(r'@127\.0\.0\.1:|host=/tmp', local):
            raise ValueError('Local only')
        import psycopg2
        connection = psycopg2.connect(local or env['DB_URL'], connect_timeout=10, options='-c statement_timeout=60000')
        if local:
            store = set()
            sys.exit(main(connection, store.add, store.discard, store.__contains__))

        def put(key):
            if storage('PUT', key) != '200':
                raise RuntimeError('Storage refused')

        def remove(key):
            if storage('DELETE', key) not in ('200', '204', '404'):
                raise RuntimeError('Storage refused')

        sys.exit(main(connection, put, remove, lambda key: storage('GET', key) == '200'))
    except Exception as error:  # noqa: BLE001 - a traceback could show the database address
        print('Stopped:', why(error))
        sys.exit(1)
