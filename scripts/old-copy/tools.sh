#!/usr/bin/env bash
# OLD-COPY: the tools on a GitHub runner. A Postgres 17 client (pg_dump can read an older server, never a newer one) and age.
set -euo pipefail
sudo install -d /usr/share/postgresql-common/pgdg
sudo curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" \
  | sudo tee /etc/apt/sources.list.d/pgdg.list >/dev/null
sudo apt-get update -qq
sudo apt-get install -y -qq postgresql-client-17 >/dev/null
echo "/usr/lib/postgresql/17/bin" >> "${GITHUB_PATH:-/dev/null}"
curl -fsSL "https://github.com/FiloSottile/age/releases/download/v${AGE_VERSION:-1.2.1}/age-v${AGE_VERSION:-1.2.1}-linux-amd64.tar.gz" | tar xz
sudo install age/age age/age-keygen /usr/local/bin/
rm -rf age
/usr/lib/postgresql/17/bin/pg_dump --version
age --version
