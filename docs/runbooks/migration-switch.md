# Moving members from the old app (MG-01, at the switch)

The move itself is built and rehearsed every week (MG-02's dry run). This page is the order to run it in on **production**, once, at the switch. Muheez runs it, or a builder runs it with him watching. Nothing here is run on staging with real data, and nothing writes to the old app.

## Before the day

- [ ] **Dry run green on `main`** (GitHub → Actions → Migration dry run, the last Monday run or a manual one). Its compare must show:
  - members 176 = 176 (or the day's count), coins equal
  - check-ins: **unexplained 0** (the rest have a reason in `migration.issues`)
  - belts: **belt changed at switch 0**, **XP after move above 0: 0** (Dec-45)
  - obligations, pardons and plans as expected
- [ ] **Read access** for `wmt_migration_ro` on the 16 tables plus `pardon_requests`, `pardon_request_reviewers`, `pardon_votes`, `comeback_plans`, `pip_plans` and `rants` (each export file is empty, not failing, without it), and read-only access to the old app's media files: the journal voice note and the rant images and voice note (Dec-49, Dec-53).
- [ ] **Production is ready:** every item in `docs/production-checklist.md` ticked, migrations applied, the WMT owner set.
- [ ] **Every older account has a profile (MG-02b).** Applying migrations runs `20270221380000_mg02b_profiles_backfill`, which prints `profiles added for older accounts: N`. Then this must print 0: `select count(*) from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id);`
- [ ] **A backup** of production from that night (F-09), and its restore test green.
- [ ] **Free day:** the switch day is a free day in both apps, so nobody's day is cut in half.

For the staging Qur’an reader smoke check, open a page in Al-Fatihah or Al-Baqarah, such as page 11. Quran Foundation pre-live serves a limited part of the Mushaf. A page outside that range can say “This page isn’t available on the test server.” After the authorised production content setup, verify a page beyond Al-Baqarah before declaring the reader ready. [Quran Foundation’s pre-live coverage](https://api-docs.quran.foundation/docs/quickstart/).

## On the day, in this order

1. **Freeze the old app.** Turn on its read-only notice; no new check-ins from here on. Note the time: that date is the **cutover**.
2. **Export it**, read-only: `psql "$OLD_APP_DB_URL" -f scripts/migration/export-old.sql` in a fresh empty folder on a trusted machine or a CI runner (never committed, never uploaded). Check the counts it prints.
3. **Load the export into production's migration schema**: `psql "$PRODUCTION_DB_URL" -f scripts/migration/load-export.sql` from the same folder. This only fills `migration.old_*`; members see nothing yet.
4. **Create the accounts** (this page's main step, below).
5. **Run the move**, in one session, with the cutover date (`YYYY-MM-DD`):
   ```sql
   select migration.run();
   select migration.run_history(null, 'YYYY-MM-DD');
   select migration.run_records(null, 'YYYY-MM-DD');
   select migration.report_checkin_gaps('YYYY-MM-DD');
   ```
   Each step is safe to run again: a second run moves nothing new (`migration.id_map`).
6. **Compare**: run the compare part of `scripts/migration/run-and-compare.sql` (from "Totals, old app vs v2") against production. It must match the last dry run.
7. **Media** (Dec-49, Dec-53): copy the old files into production files, read-only from the old app. For each file, ask the database where it goes, then upload the bytes to that key:
   - journal images: `migration.attach_journal_image(old_entry, path, mime, bytes)` (the old app has none today);
   - the journal voice note: `migration.attach_journal_voice(old_entry, path, mime, bytes)`;
   - each rant's voice note, or else its first image: `migration.attach_rant_file(old_rant, path, mime, bytes)`. A v2 post holds one file, so a rant's further images are listed in `migration.issues` (`rant_extra_image`) for an admin.

   Each returns `{file_id, r2_key}` and is safe to run again. `migration.media_plan()` gives the counts before and after; the dry run prints them.

   The rants themselves move in step 6 with `run_records`: author, date, text (whole, even past 2,000 characters), anonymity and reposts. The likes, comments and reposts tables aren't moved.
8. **Look at `migration.issues`** with an admin (`select kind, count(*) … group by kind`): no v2 account, pairs that break v2's rules, pardon days already taken, check-ins not moved, and so on. Each kind has its own fix; none blocks the switch.
9. **Announce.** Only now does anyone hear about v2: Muheez's message, with the link. Members sign in with their old email (a code, or Google with the same address).

## The beta (20 Dec): Falah, Himmah and Sabr only

Muheez runs it from GitHub; no terminal is needed.

1. **Their old-app day ends.** Tell the three families that from the cutover date they check in on v2 only, and note the date. The old app isn't frozen for anyone else.
2. **The move.** Actions → **Go live (production)** → Run workflow → step **`move`**, families `Falah, Himmah, Sabr`, cutover `YYYY-MM-DD`. Muheez approves the run in the production environment. Inside the runner, it:
   1. exports the old app (read-only);
   2. loads the export into production's migration schema;
   3. creates the families' accounts (no email sent);
   4. moves them one member at a time;
   5. prints the compare.

   The export and the email list never leave the runner, and the log shows counts only. It's safe to run again.
   - **Needs:** `OLD_APP_DB_URL` (the old app's read-only role, the same one the dry run uses on staging) in the **production** environment.
   - The numbers should match the last dry run (Actions → Migration dry run, families `Falah, Himmah, Sabr`).
3. **Media**, as switch step 7 below.
4. **Pair the unpaired** (Dec-57). In Admin → Members → **No buddy**, an admin pairs the unpaired members of each family by hand, Brother with Brother and Sister with Sister. The move isn't re-run for pairs.
5. **Announce to the three families only.**

**Fallback, from a terminal** (`scripts/migration/move.sql`, with `psql` and production's database address):
- switch steps 2–3 (export and load);
- `psql "$PRODUCTION_DB_URL" -v step=emails -v families='Falah, Himmah, Sabr' -f scripts/migration/move.sql`, which writes `users_to_move.csv` (keep it on that machine);
- `create-accounts.mjs users_to_move.csv --confirm` (step 4 below);
- `psql "$PRODUCTION_DB_URL" -v step=move -v cutover=YYYY-MM-DD -v families='Falah, Himmah, Sabr' -f scripts/migration/move.sql`.

### On 1 Jan: everyone else

The switch above, with two changes:

- Accounts: `old_users.csv` as usual. The beta members' accounts are counted as `existing`.
- **Go live → `move`** with families empty and **moved_before `2027-01-01`** does steps 2–6 in one run. Or, from a terminal, step 5 runs `move.sql` with `-v moved_before=2027-01-01` instead of the four `select`s:
  ```bash
  psql "$PRODUCTION_DB_URL" -v step=move -v cutover=YYYY-MM-DD -v families='' -v moved_before=2027-01-01 -f scripts/migration/move.sql
  ```
  This leaves out the members moved in the beta. Otherwise their history would be run again over the days they have lived in v2 since 20 Dec. A re-run on 1 Jan still finishes anyone that day's run left half done.
- **The beta families' payments (Dec-58).** They kept paying in the old app until 1 Jan. The same run, because `moved_before` is given, also runs `migration.rerun_beta_payments`. For every member moved before that date it:
  - adds each confirmed old-app payment not yet in v2 (once each);
  - moves their paid-until on to the end of their latest paid month, when that's later. A past-due or blocked membership paid this way is active again.

  Nothing else of theirs runs again. The log shows counts only: beta members, payments added, paid-until moved on. The rehearsal (**then_rest**) runs it too and should add 0, because nothing new has been paid. **Run the move before adding `payments` to `LIVE_WORKERS`**, so no renewal is claimed from an out-of-date paid-until.

The rehearsal for both is Actions → Migration dry run, families `Falah, Himmah, Sabr`, with **then_rest** ticked. It moves the families, then everyone else as on 1 Jan, and compares everyone.

## Step 4: creating the accounts

`migration.run` finds each member by email in Supabase Auth, so the accounts come first. They are made through the Auth admin API, never by writing `auth.users`:

```bash
SUPABASE_URL=https://hnrqxljywcecfucvtyrh.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=… \
node scripts/migration/create-accounts.mjs old_users.csv --confirm
```

- **No email is sent.** Each account is created with its email confirmed and no invite, so members first hear of v2 at step 9. Sign-in is the usual email code or Google.
- **Safe to run twice:** an email that already has an account (someone who joined v2 early) is counted as `existing` and left alone; `migration.run` then links that account.
- **Counts only:** it prints `{"emails", "not_an_email", "created", "existing", "failed"}` and never an address.
- **`not_an_email` must be 0** and **`failed` must be 0**; either above 0 exits with an error. For `not_an_email`, find the rows in the export (on the trusted machine, never in chat or CI logs) and fix them with Muheez before step 5: those members would have no account. For `failed`, run it again (it skips what was made).
- **The key:** production's service-role key is pasted by Muheez into the terminal for this one run (or into a one-off GitHub Environment secret), and never committed, logged or kept. Staging's key is never used for production.
- Owners and admins in the old app come in as admins of the WMT Space and pay no fee (Dec-46).

## If something goes wrong

- **Before step 9**, nobody has seen v2: fix and run the step again (every step is idempotent). For anything worse, restore the night's backup (F-09) and start again from step 3.
- **Accounts made by mistake** (wrong project): delete them in Supabase → Authentication, or with the admin API, before anyone signs in.
- **After step 9**, don't restore over members' new data; fix forward, and say so on #27.
