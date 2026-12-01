#!/bin/bash
# First boot of the dev host (EC2 user data, Amazon Linux 2023; docs/plans/aws-deployment-plan.md).
# Installs Docker and Compose, generates this environment's secrets once (kept on the host and copied
# to Parameter Store as SecureString so the team can seed through a tunnel; never printed, never in
# Terraform state), and deploys the last image tag if there is one.
set -euo pipefail
REGION="${region}"
PREFIX="${prefix}"
COMPOSE_VERSION="${compose_version}"

dnf install -y docker
systemctl enable --now docker
mkdir -p /usr/local/lib/docker/cli-plugins
base="https://github.com/docker/compose/releases/download/v$COMPOSE_VERSION"
curl -fsSL -o /usr/local/lib/docker/cli-plugins/docker-compose "$base/docker-compose-linux-x86_64"
expected="$(curl -fsSL "$base/docker-compose-linux-x86_64.sha256" | cut -d' ' -f1)"
echo "$expected  /usr/local/lib/docker/cli-plugins/docker-compose" | sha256sum -c -
chmod 0755 /usr/local/lib/docker/cli-plugins/docker-compose

mkdir -p /opt/ccwis/files /opt/ccwis/postgres-init
chmod 0700 /opt/ccwis
echo "$REGION" > /opt/ccwis/region
echo "$PREFIX" > /opt/ccwis/prefix

# Keycloak keeps its tables in their own schema, as in the local stack.
echo 'CREATE SCHEMA IF NOT EXISTS keycloak;' > /opt/ccwis/postgres-init/01-keycloak-schema.sql

if [ ! -f /opt/ccwis/.env.secrets ]; then
  rand() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c "$1"; }
  {
    echo "POSTGRES_USER=ccwis"
    echo "POSTGRES_PASSWORD=$(rand 32)"
    echo "POSTGRES_DB=ccwis"
    echo "KEYCLOAK_ADMIN=ccwis-admin"
    echo "KEYCLOAK_ADMIN_PASSWORD=$(rand 32)"
    echo "TENANT_AGENCY_ID=$(cat /proc/sys/kernel/random/uuid)"
    echo "AFCARS_RECORD_KEY=$(rand 48)"
    echo "VENDOR_TIN_KEY=$(rand 48)"
    echo "DEV_USER_PASSWORD=$(rand 20)"
    echo "ORIGIN_VERIFY=$(aws ssm get-parameter --region "$REGION" --name "/$PREFIX/origin-verify" --with-decryption --query Parameter.Value --output text)"
  } > /opt/ccwis/.env.secrets
  chmod 0600 /opt/ccwis/.env.secrets
  # The team reads these to seed and sign in (aws ssm get-parameter --with-decryption).
  while IFS='=' read -r key value; do
    [ "$key" = "ORIGIN_VERIFY" ] && continue
    aws ssm put-parameter --region "$REGION" --name "/$PREFIX/secrets/$key" --type SecureString --overwrite --value "$value" >/dev/null
  done < /opt/ccwis/.env.secrets
fi

aws s3 cp --region "$REGION" "s3://$(aws ssm get-parameter --region "$REGION" --name "/$PREFIX/deploy-bucket" --query Parameter.Value --output text)/host/deploy.sh" /opt/ccwis/deploy.sh
chmod 0755 /opt/ccwis/deploy.sh
TAG="$(aws ssm get-parameter --region "$REGION" --name "/$PREFIX/image-tag" --query Parameter.Value --output text)"
if [ "$TAG" != "none" ]; then /opt/ccwis/deploy.sh "$TAG"; fi
