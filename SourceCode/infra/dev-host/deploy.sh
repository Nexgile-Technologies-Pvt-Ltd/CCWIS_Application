#!/bin/bash
# Deploys an image tag on the dev host (docs/plans/aws-deployment-plan.md, "Dev environment"). Run by
# the pipeline through AWS Systems Manager (no SSH): sync the host files, pull the images, migrate,
# load the product defaults, restart. Prints no secrets.
set -euo pipefail
# The whole script is one block: bash reads it all before running, so the step that replaces this
# file (the host files sync below) cannot change the script while it runs.
{
cd /opt/ccwis

TAG="${1:?usage: deploy.sh <image-tag>}"
REGION="$(cat /opt/ccwis/region)"
PREFIX="$(cat /opt/ccwis/prefix)"

param() { aws ssm get-parameter --region "$REGION" --name "/$PREFIX/$1" --query Parameter.Value --output text; }

# Host files (compose, edge, Keycloak realm and theme) come from the deploy bucket.
# Keycloak caches its theme in production mode: note whether the theme changes, to restart it.
theme_sum() { find /opt/ccwis/keycloak/themes -type f -exec sha256sum {} + 2>/dev/null | sort | sha256sum; }
THEME_BEFORE="$(theme_sum)"
aws s3 sync --region "$REGION" --delete --exclude "postgres-init/*" "s3://$(param deploy-bucket)/host/" /opt/ccwis/files/
cp -r /opt/ccwis/files/. /opt/ccwis/
THEME_AFTER="$(theme_sum)"
chmod 0755 /opt/ccwis/deploy.sh

# The database: Amazon RDS once /<prefix>/db-host exists (infra/terraform/envs/dev-database), else
# the host's own postgres service. Same database, user and password either way (.env.secrets).
DB_HOST="$(param db-host 2>/dev/null || true)"

# Public settings from Parameter Store; generated secrets stay in .env.secrets (root only).
{
  if [ -n "$DB_HOST" ]; then
    echo "POSTGRES_HOST=$DB_HOST"
    # RDS requires TLS. Inside the VPC the certificate is not verified (no CA bundle in the images).
    echo "POSTGRES_URL_OPTIONS=?sslmode=no-verify"
    echo "POSTGRES_JDBC_OPTIONS=?sslmode=require"
  else
    echo "COMPOSE_PROFILES=local-db"
  fi
  echo "PUBLIC_URL=$(param public-url)"
  echo "REGISTRY=$(param registry)"
  echo "DOCUMENTS_BUCKET=$(param documents-bucket)"
  # Increment 136: the audit export bucket, once Terraform has created it.
  echo "AUDIT_EXPORT_BUCKET=$(param audit-bucket 2>/dev/null || true)"
  echo "AWS_REGION=$REGION"
  echo "IMAGE_TAG=$TAG"
} > /opt/ccwis/.env.public
cat /opt/ccwis/.env.public /opt/ccwis/.env.secrets > /opt/ccwis/.env
chmod 0600 /opt/ccwis/.env

aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "$(param registry | cut -d/ -f1)" >/dev/null
docker compose pull --quiet
if [ -n "$DB_HOST" ]; then
  # The local database is not used; its volume stays (the way back: delete db-host, redeploy).
  docker compose stop postgres >/dev/null 2>&1 || true
  docker compose up -d keycloak clamav
else
  docker compose up -d postgres keycloak clamav
fi
if [ "$THEME_BEFORE" != "$THEME_AFTER" ]; then docker compose restart keycloak; fi
# Migrations and the product-default configuration, with the new image, before it serves.
docker compose run --rm --no-deps api node_modules/@ccwis/db/dist/migrate.js
# The product defaults belong to the agency, which the first seed creates (tools/seed-dev.mjs, which
# also provisions); until then there is nothing to provision into.
AGENCY="$(grep '^TENANT_AGENCY_ID=' /opt/ccwis/.env | cut -d= -f2)"
[[ "$AGENCY" =~ ^[0-9a-f-]{36}$ ]] || { echo "TENANT_AGENCY_ID is not a uuid"; exit 1; }
# psql from the postgres image (not the running service), so it works with RDS too.
agency_seeded() {
  docker compose run --rm --no-deps -T -e PGHOST="${DB_HOST:-postgres}" -e PGSSLMODE=prefer \
    -e SQL="select 1 from platform.agency where id = '$AGENCY'" --entrypoint sh postgres \
    -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "$SQL"' | grep -q 1
}
if agency_seeded; then
  docker compose run --rm --no-deps api dist/cli/provision.js
else
  echo "agency not seeded yet: skipping provisioning (the seed provisions)"
fi
docker compose up -d --remove-orphans
docker image prune -f >/dev/null
aws ssm put-parameter --region "$REGION" --name "/$PREFIX/deployed-tag" --type String --overwrite --value "$TAG" >/dev/null
echo "deployed $TAG"
# Increment 136: the scheduled jobs (audit sealing and export, timers, monthly jobs).
# Amazon Linux 2023 has no cron daemon: a systemd timer (Persistent catches up after the host was
# stopped). Logs: journalctl -u ccwis-jobs. Increment 162: hourly, at minute 30, for the notification
# reminders and escalations; every other job claims its own period (a day, a month) and runs once.
rm -f /etc/cron.d/ccwis-jobs
cat > /etc/systemd/system/ccwis-jobs.service <<'UNIT'
[Unit]
Description=CCWIS scheduled jobs (apps/api dist/cli/jobs.js)
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
WorkingDirectory=/opt/ccwis
ExecStart=/usr/bin/docker compose run --rm --no-deps api dist/cli/jobs.js
UNIT
cat > /etc/systemd/system/ccwis-jobs.timer <<'UNIT'
[Unit]
Description=CCWIS scheduled jobs, hourly at minute 30

[Timer]
OnCalendar=*-*-* *:30:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now ccwis-jobs.timer
exit
}
