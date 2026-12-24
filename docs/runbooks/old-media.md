# Photos and voice notes on old posts

The posts of members who moved came into v2 as words only. This brings their photos and voice notes. It can be done any time after 1 January, and nothing waits for it.

**Nobody opens the old app's files until Muheez says yes on #830.** Only `counts` may be run before that.

## What Muheez is asked, once

> May we copy the photos and voice notes on moved members' old Community posts into v2? The script reads them as one ordinary old-app account, made for this and closed after. It can't change or delete anything of a member's. The files are checked one at a time, go straight to v2's private store, and nobody looks at them. Journals aren't included.

**If yes, he does three things:**
1. **Make a new account in the old app,** with an email and password used nowhere else. Not his own, and not an admin's.
2. **GitHub → Settings → Environments → production**, add:
   - variable `OLD_APP_URL`: the old app's Supabase address
   - secret `OLD_APP_ANON_KEY`: the old app's public key, the one its web page already uses
   - secrets `OLD_MEDIA_EMAIL` and `OLD_MEDIA_PASSWORD`: that new account
3. **Nothing else.** It needs no master key (`service_role`), no database password and no change to the old app. v2's own database and file store are already there.

## The order

Actions → **Old posts' photos and voice notes**. The Reviewer runs each one, from `main`.

| Step | What it does | Check |
| --- | --- | --- |
| `counts` | Counts the files on old posts, from the last export. Opens nothing | `to copy` is what will come |
| `look` | Opens every file in memory and checks its kind and size. Writes nothing | `ready` is what will come. The others are explained below. Muheez says whether that's fine |
| `copy` | Copies one file at a time, then checks every one | `Check`: only `right`, and the last line says OK |
| `check` | The check alone, whenever wanted | The same |

Then open two or three moved members' posts in Community, with their say, and play a voice note. Run `counts` once more: `to copy` is only what `look` said can't come.

**Afterwards:** close the reading account in the old app, and delete the variable and the three secrets.

## What the words mean

| Word | Meaning |
| --- | --- |
| `post not in v2` | The person hasn't moved, or the post was hidden in the old app. Nothing to do |
| `no room on the post` | A fifth photo, or a photo beside a voice note. A v2 post holds four photos or one voice note |
| `not in the old app` | The old app has no such file |
| `wrong type` | Not a photo or voice note v2 can show, such as an iPhone's own photo format |
| `too big`, `empty` | Over 10 MB, or nothing in it |
| `failed …` | It didn't work this time. That post is as it was. Run `copy` again: it goes on with what is left |

If it stops with `old app sign in refused`, the email or password is wrong. `old app shows this account no files` means the account may not open them: stop, and tell Claude 9.

## Good to know

- **90 days:** like every file in v2, they're deleted 90 days after they're copied. The words stay.
- **Undoing it:** delete the files' rows, and the posts are words again. The old app still has the originals.
- **Members who come later** (Move me, or the 1 January run): run it again, and it brings only theirs.
- **Tried on made-up posts only,** with stand-ins for the old app and the store: `scripts/migration/old-media.node-check.mjs`. It has never met a real old file, which is what `look` is for.
