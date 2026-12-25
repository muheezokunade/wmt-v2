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
   - every table has the same row count as the source had;
   - every bucket has the same number of files and bytes.

**What the logs show:** counts, sizes, and table and bucket names. Never a row, a file name or a path. pg_restore's own messages can quote a row, so only their number is shown.

**Practice:** every push or pull request that touches it runs the same two scripts on made-up data:
- a Postgres with made-up members;
- a local S3 store with made-up files;
- a throwaway key.

It also checks that the proof fails when one row is missing.

## The access it needs, made for this and removed after

Muheez does steps 1, 2 and 4; Muheez or Claude 1 does step 3. Builders never see these values.

1. **A temporary read-only login on the OLD project.** In the OLD project's SQL Editor (check the project name first), with a long random password that goes only into GitHub:
   ```sql
   create role wmt_copy login password '<long random password>' bypassrls valid until '2026-12-29';
   grant pg_read_all_data to wmt_copy;
   ```
   - **`pg_read_all_data`** reads every table in every schema, auth and storage included.
   - **`bypassrls`** is needed so row-level security doesn't hide rows.
   - **`valid until`** makes the login stop working on its own even if step 5 is forgotten.
   - **If Supabase refuses `bypassrls`:** use the project's own `postgres` connection string instead, and reset the database password in step 5.
   - **The address:** the **session pooler** connection string (Project settings → Database → Connection string → Session pooler), with the user `wmt_copy.<old project ref>`. It goes into the secret `OLD_COPY_DB_URL`.
2. **A temporary Storage S3 key on the OLD project.**
   - Go to Project settings → Storage → S3 Connection. Turn the connection on, then **New access key** (name it `wmt-copy`).
   - Put the endpoint, region, key ID and secret into `OLD_COPY_S3_ENDPOINT`, `OLD_COPY_S3_REGION`, `OLD_COPY_S3_KEY_ID` and `OLD_COPY_S3_SECRET`.
3. **The copy's own bucket in Cloudflare R2.**
   - Make a new bucket, `wmt-old-app-copy`, with **no lifecycle rule**.
   - Make an R2 API token with **Object Read & Write on that bucket only**. Its key ID and secret go into `R2_OLD_COPY_ACCESS_KEY_ID` and `R2_OLD_COPY_SECRET_ACCESS_KEY`.
   - Set the bucket's name in the variable `OLD_COPY_BUCKET`.
4. **GitHub.**
   - Create the environment `old-app-copy` (Settings → Environments). Give it the secrets above, and the same `BACKUP_AGE_IDENTITY` as the backups use.
   - `vars.BACKUP_AGE_RECIPIENT` and `vars.CLOUDFLARE_ACCOUNT_ID` are the repository's own.
   - Optional: require Muheez's approval on the environment.
5. **After a green run** (the same day), remove the access:
   - In the OLD project's SQL Editor: `drop role wmt_copy;` (or reset the database password, if step 1 used `postgres`).
   - Revoke the `wmt-copy` S3 key, and turn the S3 connection off if it was off before.
   - Delete the `OLD_COPY_*` secrets from the environment.
   - Keep the R2 bucket and its token's secrets: the copy stays readable with the backups' private key.

## Running it

1. Actions → **Old app's private copy** → Run workflow, on `main`, target `old-app`.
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
