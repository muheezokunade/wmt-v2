# Deleting accounts (You › Settings › Delete my account)

Asking signs the member out and closes the account to them at once. A nightly job then deletes it: **Account deletion**
(`accounts.yml`), 03:30 UTC (04:30 Lagos), staging and production separately.

| | Staging | Production |
| --- | --- | --- |
| Script | `scripts/accounts/delete.sh` | `scripts/accounts/production.py` |
| Switch (repository variable) | `ACCOUNT_DELETION` | `ACCOUNT_DELETION_PRODUCTION` |
| Switched off | Lists test accounts | Counts only |

**The production switch needs Muheez's yes.** Until it's `true`, nobody is deleted there.

## What goes and what stays

- **Goes:** their files in storage first, then the account and everything that was theirs: goals, ticks, history, coins,
  journal, posts in Community and in their family, saved cards, billing email and phone number. Their 2027 and event sign-ups, and their feedback on an event, go too: every one made with the account's
  confirmed email address. A name or a phone number is never enough to match.
- **Stays, without the person:** payment, invoice, refund and membership records, for 6 years (DEC-32), and one audit line.
- **Backups** still hold them until each backup is 30 days old.
- **Not touched:** the old app, and a sign-up made with a different email address or by someone with no account.

## How it protects people

- Nobody who didn't ask is ever deleted: the database checks it again for each account.
- If more than 20 are waiting, it deletes nobody and fails, so a person looks first. `ACCOUNT_DELETION_LIMIT` changes the number.
- A group's only owner is held, and shows in the count. Give the group another owner first.
- One account that fails waits for the next night. The others still go.
- The log is public, so it has counts and database rule names only. Never who.

## Rehearsing it on staging

Actions › Account deletion › Run workflow › `staging-proof`. It makes four people of its own, three ask as the app does,
the production code deletes them, and every other row in the database is compared before and after. Then it takes away
what it made. It stops at once if someone else is waiting to be deleted there. The log has counts only.

## Switching it on in production

1. Run it by hand: Actions › Account deletion › Run workflow › `production`, "delete" unticked. Read the count.
2. Muheez says yes on #27 to that count.
3. Set `ACCOUNT_DELETION_PRODUCTION` to `true`. The next night deletes, or run it by hand with "delete" ticked.
4. Check the log: `waiting` equals `deleted` plus `held`, and `failed` is 0.

To stop it, set the variable to `false`. An account already deleted can only come back from a backup.

## When it fails

- `CheckViolation … table rule`: a database rule stops the deletion. Fix it with a migration, and add the case to
  `scripts/accounts/rehearse.py`.
- `RuntimeError`: storage refused, usually for a moment. It tries again the next night.
- `More than 20 accounts are waiting`: find out why before raising the limit.
