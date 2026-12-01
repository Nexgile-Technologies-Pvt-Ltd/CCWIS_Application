#!/bin/bash
# Builds, scans, pushes and deploys the images to the AWS dev environment
# (docs/plans/aws-deployment-plan.md, "Dev environment"). Run by Bitbucket Pipelines on Development
# with its OIDC token, so there are no AWS keys anywhere. Repository variables (not secrets):
# DEV_DEPLOY_ROLE_ARN, DEV_AWS_REGION, DEV_REGISTRY, DEV_INSTANCE_ID, DEV_DEPLOY_BUCKET.
set -euo pipefail

if [ -z "${DEV_DEPLOY_ROLE_ARN:-}" ]; then
  echo "DEV_DEPLOY_ROLE_ARN is not set: the dev environment does not exist yet; nothing to deploy."
  exit 0
fi

TAG="${BITBUCKET_COMMIT:0:12}"
export AWS_REGION="$DEV_AWS_REGION" AWS_ROLE_ARN="$DEV_DEPLOY_ROLE_ARN"
export AWS_WEB_IDENTITY_TOKEN_FILE="$PWD/.oidc-token"
echo "$BITBUCKET_STEP_OIDC_TOKEN" > "$AWS_WEB_IDENTITY_TOKEN_FILE"
trap 'rm -f "$AWS_WEB_IDENTITY_TOKEN_FILE"' EXIT

export DOCKER_BUILDKIT=1
for app in api worker portal-api; do
  docker build -f infra/images/node-service.Dockerfile --build-arg APP="$app" -t "$DEV_REGISTRY/$app:$TAG" .
done
for site in web portal; do
  docker build -f infra/images/static-site.Dockerfile --build-arg SITE="$site" -t "$DEV_REGISTRY/$site:$TAG" .
done

# High and critical findings block the deploy (Bitbucket does not allow the Docker socket in
# containers, so the scan reads saved archives).
for img in api worker portal-api web portal; do
  docker save -o "$img.tar" "$DEV_REGISTRY/$img:$TAG"
  docker run --rm -v "$PWD:/work" aquasec/trivy:0.67.2 image --skip-version-check \
    --severity HIGH,CRITICAL --ignore-unfixed --ignorefile /work/infra/images/.trivyignore --exit-code 1 --input "/work/$img.tar"
  rm "$img.tar"
done

aws ecr get-login-password | docker login --username AWS --password-stdin "${DEV_REGISTRY%%/*}" >/dev/null
for img in api worker portal-api web portal; do docker push --quiet "$DEV_REGISTRY/$img:$TAG"; done

# Host files (compose, edge, Keycloak realm and theme), then the deploy on the host.
aws s3 sync --delete infra/dev-host/ "s3://$DEV_DEPLOY_BUCKET/host/" --exclude "bootstrap.sh"
aws s3 cp infra/docker/keycloak/realm-ccwis.json "s3://$DEV_DEPLOY_BUCKET/host/keycloak/realm-ccwis.json"
aws s3 sync --delete infra/docker/keycloak/themes/ccwis/ "s3://$DEV_DEPLOY_BUCKET/host/keycloak/themes/ccwis/"
aws ssm put-parameter --name /ccwis-dev/image-tag --type String --overwrite --value "$TAG" >/dev/null

COMMAND_ID="$(aws ssm send-command --instance-ids "$DEV_INSTANCE_ID" --document-name AWS-RunShellScript \
  --comment "deploy $TAG" --parameters "commands=[\"/opt/ccwis/deploy.sh $TAG\"]" \
  --query Command.CommandId --output text)"
aws ssm wait command-executed --command-id "$COMMAND_ID" --instance-id "$DEV_INSTANCE_ID" || true
STATUS="$(aws ssm get-command-invocation --command-id "$COMMAND_ID" --instance-id "$DEV_INSTANCE_ID" --query Status --output text)"
echo "deploy $TAG: $STATUS"
[ "$STATUS" = "Success" ]

# Smoke test through CloudFront: the app and sign-in answer.
URL="$(aws ssm get-parameter --name /ccwis-dev/public-url --query Parameter.Value --output text)"
curl -fsS -o /dev/null "$URL/"
curl -fsS -o /dev/null "$URL/realms/ccwis/.well-known/openid-configuration"
echo "dev environment answers at $URL"
