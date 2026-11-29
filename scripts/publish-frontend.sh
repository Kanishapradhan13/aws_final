#!/bin/bash
# Upload the frontend with a generated config.json and clear the CloudFront cache.
# Used by deploy.sh and by the pipeline. Reads:
#   SITE_BUCKET DISTRIBUTION_ID USER_POOL_ID CLIENT_ID  (required)
#   WS_URL  (empty until the events stack exists: the page then only polls)
set -euo pipefail
cd "$(dirname "$0")/.."
: "${SITE_BUCKET:?}" "${DISTRIBUTION_ID:?}" "${USER_POOL_ID:?}" "${CLIENT_ID:?}"
case $SITE_BUCKET in cafe-*) ;; *) echo "refusing to publish to $SITE_BUCKET" >&2; exit 1 ;; esac
region=${AWS_REGION:-us-east-1}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# Listed one by one so that config.local.json can never be uploaded.
cp -R frontend/index.html frontend/staff.html frontend/css frontend/js "$work/"
# Menu photos, if any, and the list of them, so that the page only asks for photos
# that exist.
mkdir "$work/images"
photos=()
for photo in frontend/images/*.jpg; do
  [ -e "$photo" ] || continue
  cp "$photo" "$work/images/"
  photos+=("${photo##*/}")
done
jq -cn '{photos: $ARGS.positional}' --args ${photos[@]+"${photos[@]}"} >"$work/images/index.json"
echo "Menu photos: ${#photos[@]}"
jq --arg ws "${WS_URL:-}" --arg region "$region" --arg pool "$USER_POOL_ID" --arg client "$CLIENT_ID" \
  '.wsUrl = $ws | .cognito = {region: $region, userPoolId: $pool, clientId: $client} | del(.devLogin)' \
  frontend/config.json >"$work/config.json"

echo "Generated config.json:"
cat "$work/config.json"
aws s3 sync "$work/" "s3://$SITE_BUCKET/" --delete --cache-control no-cache --region "$region"
aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION_ID" --paths '/*' \
  --query 'Invalidation.[Id,Status]' --output text
echo "Frontend published"
