# The old app's private copy (OLD-COPY)

**What it is:** one full copy of the OLD app's Supabase project, `muheezokunade/wmt`. It holds the whole database and every stored file, so the old project can move to a Free organisation (Tuesday 29 December, Muheez's yes that day) without anything being lost.

**How it's made:** the workflow **Old app's private copy** (`.github/workflows/old-app-copy.yml`) runs `scripts/old-copy/copy.sh` and then `scripts/old-copy/proof.sh`:

1. **The copy.**
   - `pg_dump` takes the whole database through a temporary read-only login.
   - Every table's row count is read in the same run.
   - Every Storage bucket is downloaded through Supabase Storage's S3 endpoint with a temporary key. The source's own listing gives the count and total size.
2. **Encryption before it leaves.**
   - It's one tar, encrypted on the runner with age to the backups' public key (`vars.BACKUP_AGE_RECIPIENT`).
   - It's uploaded to **its own R2 bucket**, `old-app/<UTC time>/old-app-copy.tar.age`, with a `manifest.txt` of counts beside it.
   - That bucket has **no lifecycle rule**, so the nightly backups' 30-day clean-up never reaches it.
3. **The proof.** The copy is downloaded again, decrypted with `BACKUP_AGE_IDENTITY` and checked byte for byte against the manifest. Then it's restored into a throwaway Supabase database on the runner. It passes only if:
   - **the dump itself** holds every table's rows, as many as the source had (this decides, whatever Supabase version the throwaway database is);
   - every restored table has the same count, or else pg_restore said it couldn't load that table, because the old auth and storage tables are older than the throwaway database's own. Such a table is reported as a warning, and the copy holds all its rows. A difference with no load error fails;
   - every bucket has the same number of files and bytes.

**What the logs show:**
- **Every command's error text** stays on the runner. The log gets the step, its exit code and how many lines were held back. Anything held back is printed once, encrypted to the Reviewer's certificate, as `scripts/go-live/private-log.sh` does.
- **The real copy shows counts only:** tables and buckets are numbered, and their names go into the encrypted part.
- **Practice** shows the made-up names.

**Practice:** every push or pull request that touches it runs the same two scripts on made-up data:
- a Postgres with made-up members;
- a local S3 store with made-up files;
- a throwaway key.

It also checks that the proof fails when one row is missing.

## The access it needs, made for this and taken back after

The real copy runs in the **production** environment. That environment already has the old app's read-only login
(`OLD_APP_DB_URL`), the backups' R2 token (`R2_BACKUPS_*`), and the backups' keys (`vars.BACKUP_AGE_RECIPIENT`,
`BACKUP_AGE_IDENTITY`). Only three things are added. Builders never see their values.

1. **Let the old app's read-only login read everything.** It runs in the OLD project's SQL Editor (check the project name
   first). Use the role name in `OLD_APP_DB_URL`, the part before the dot in its user:
   ```sql
   alter role <that role> bypassrls;
   grant pg_read_all_data to <that role>;
   ```
   - `pg_read_all_data` reads every table in every schema, auth and storage included.
   - `bypassrls` stops row-level security hiding rows.
   - If Supabase refuses `bypassrls`, say so on the board before going further.
2. **A Storage S3 key on the OLD project** (Muheez).
   - Go to Project settings → Storage → S3 Connection. Turn the connection on, then **New access key** (name it `wmt-copy`).
   - Its key ID and secret go into the production secrets `OLD_COPY_S3_KEY_ID` and `OLD_COPY_S3_SECRET`.
   - The endpoint and region are worked out from `OLD_APP_DB_URL`. Set `OLD_COPY_S3_ENDPOINT` and `OLD_COPY_S3_REGION` only if
     the run says it can't tell.
3. **The copy's own bucket in Cloudflare R2** (Muheez or Claude 1).
   - Make a new bucket, `wmt-old-app-copy`, with **no lifecycle rule**.
   - Add it to what the **existing** backups R2 token may reach (Object Read & Write).
   - If you give it another name, set the production variable `OLD_COPY_BUCKET` to that name.
4. **After a green run**, the same day:
   - In the OLD project's SQL Editor:
     ```sql
     alter role <that role> nobypassrls;
     revoke pg_read_all_data from <that role>;
     ```
   - Revoke the `wmt-copy` S3 key, and turn the S3 connection off if it was off before.
   - Delete `OLD_COPY_S3_KEY_ID` and `OLD_COPY_S3_SECRET`.
   - Keep the bucket: the copy stays readable with the backups' private key.

## Running it

1. Actions → **Old app's private copy** → Run workflow, on `main`, target `old-app` (it runs in production, so production's approval applies).
   - It refuses to run if a secret is missing, or if the database address is v2's production project.
2. **A green run ends with `PROOF: the copy is whole.`** and the key it was kept under. Write that key in the night order.
3. **A red run keeps nothing new.** Read which table or bucket differs, fix and run again: each run is a new, separate copy.

## Reading the copy back

1. Download `old-app/<time>/old-app-copy.tar.age` from the bucket.
2. Run `age -d -i <backups private key> -o copy.tar old-app-copy.tar.age`, then `tar -xf copy.tar`.
3. You get:
   - `db.dump` (`pg_restore --no-owner --no-acl`);
   - `files/<bucket>/…`;
   - `source-counts.csv` and `source-files.csv`.
