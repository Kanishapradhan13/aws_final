#!/bin/bash
# Deploy the cafe stacks. Safe to run again: unchanged stacks are left alone.
#
#   scripts/deploy.sh layer1 | layer2 | layer3 | layer4 | layer5 | monitoring | edge | all
#
# Optional environment variables (a value not given keeps its current setting):
#   ADMIN_EMAIL            required the first time layer3 runs
#   ALLOWED_EMAIL_DOMAINS  default rub.edu.bt
#   DESIRED_COUNT          tasks per service, default 1
#   ENABLE_XRAY            true or false, default false
#   THROTTLE_RATE, THROTTLE_BURST   API limits, default 50 and 100
#   SUMMARY_DATE           date for the layer4 check, default today in Thimphu
#   CAFE_ACCOUNT_ID        stop unless this account is in use
#   CAFE_YES=1             do not ask for confirmation
# shellcheck source=lib/common.sh
source "$(dirname "$0")/lib/common.sh"
cd "$ROOT" || exit 1

usage() { sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }

# Lambda code: the sources plus production dependencies only.
build_lambdas() {
  step "Building the Lambda code"
  rm -rf .build/lambdas
  mkdir -p .build/lambdas
  cp -R lambdas/src lambdas/package.json lambdas/package-lock.json .build/lambdas/
  npm ci --prefix .build/lambdas --omit=dev --no-audit --no-fund
}

# deploy_sam <short name> [Key=Value ...]  uploads the code, then deploys.
deploy_sam() {
  local short=$1 bucket
  shift
  bucket=$(require_export cafe-code-bucket)
  aws cloudformation package --template-file "infra/$short.yaml" --s3-bucket "$bucket" \
    --s3-prefix lambda --output-template-file ".build/$short.packaged.yaml" >/dev/null
  deploy_stack "$short" ".build/$short.packaged.yaml" "$@"
}

# The commit id, marked when the service folders have uncommitted changes.
image_tag() {
  local tag
  tag=$(git rev-parse HEAD)
  [ -z "$(git status --porcelain -- services)" ] || tag="$tag-dirty-$(date +%Y%m%d%H%M%S)"
  echo "$tag"
}

push_images() {
  local tag=$1 service uri
  step "Building and pushing ARM64 images, tag $tag"
  uri=$(require_export cafe-menu-repo-uri)
  aws ecr get-login-password | docker login --username AWS --password-stdin "${uri%%/*}"
  for service in menu order; do
    uri=$(require_export "cafe-$service-repo-uri")
    if aws ecr describe-images --repository-name "cafe-$service-service" \
         --image-ids imageTag="$tag" >/dev/null 2>&1; then
      log "cafe-$service-service:$tag is already pushed"
    else
      # No provenance attestation, so each build counts once towards "keep 5 images".
      docker buildx build --platform linux/arm64 --provenance=false --push \
        --tag "$uri:$tag" "services/$service"
    fi
  done
}

publish_frontend() {
  step "Publishing the frontend"
  SITE_BUCKET=$(require_export cafe-site-bucket) \
  DISTRIBUTION_ID=$(require_export cafe-distribution-id) \
  USER_POOL_ID=$(require_export cafe-user-pool-id) \
  CLIENT_ID=$(require_export cafe-user-pool-client-id) \
  WS_URL=$(export_value cafe-ws-url) \
    bash scripts/publish-frontend.sh
}

deploy_edge() {
  local ws params
  params=()
  ws=$(export_value cafe-ws-url)
  [ -n "$ws" ] && params+=("WebSocketUrl=$ws")
  [ -n "${THROTTLE_RATE:-}" ] && params+=("ThrottleRateLimit=$THROTTLE_RATE")
  [ -n "${THROTTLE_BURST:-}" ] && params+=("ThrottleBurstLimit=$THROTTLE_BURST")
  deploy_stack edge infra/edge.yaml ${params[@]+"${params[@]}"}
}

layer1() {
  step "Layer 1: network, data, auth"
  deploy_stack network infra/network.yaml
  deploy_stack data infra/data.yaml
  build_lambdas
  local params
  params=()
  [ -n "${ALLOWED_EMAIL_DOMAINS:-}" ] && params+=("AllowedEmailDomains=$ALLOWED_EMAIL_DOMAINS")
  deploy_sam auth ${params[@]+"${params[@]}"}
}

layer2() {
  step "Layer 2: images, load balancer, services, edge, frontend"
  need docker
  docker info >/dev/null 2>&1 || die "Docker is not running"
  require_export cafe-user-pool-id >/dev/null

  # First time only: create the repositories before there is anything to run.
  # This must never run once services exist, because it would remove them.
  local services=none
  if stack_exists cafe-compute; then
    services=$(aws cloudformation describe-stacks --stack-name cafe-compute \
      --query "Stacks[0].Parameters[?ParameterKey=='DeployServices'].ParameterValue | [0]" --output text)
  fi
  if [ "$services" != true ]; then
    deploy_stack compute infra/compute.yaml DeployServices=false
  fi

  local tag
  tag=$(image_tag)
  push_images "$tag"
  deploy_stack alb infra/alb.yaml

  local params
  params=(DeployServices=true "ImageTag=$tag")
  [ -n "${DESIRED_COUNT:-}" ] && params+=("DesiredCount=$DESIRED_COUNT")
  [ -n "${ENABLE_XRAY:-}" ] && params+=("EnableXRay=$ENABLE_XRAY")
  deploy_stack compute infra/compute.yaml "${params[@]}"

  deploy_edge
  publish_frontend
  log "Site: $(require_export cafe-cloudfront-url)"
  log "To load the sample menu: AWS_REGION=$REGION node services/menu/scripts/seed-menu.js"
}

layer3() {
  step "Layer 3: events"
  local params
  params=()
  [ -n "${ADMIN_EMAIL:-}" ] && params+=("AdminEmail=$ADMIN_EMAIL")
  if ! stack_exists cafe-events && [ -z "${ADMIN_EMAIL:-}" ]; then
    die "set ADMIN_EMAIL for the first deployment of the events stack"
  fi
  build_lambdas
  deploy_sam events ${params[@]+"${params[@]}"}
  # The WebSocket URL now exists: pass it to the edge outputs and the page.
  deploy_edge
  publish_frontend
  log "Confirm the subscription email from AWS, or no summary or alarm will arrive."
}

layer4() {
  step "Layer 4: check the daily summary (this sends the admin email)"
  stack_exists cafe-events || die "deploy layer3 first"
  local payload='{}' out=.build/summary-response.json error date
  [ -n "${SUMMARY_DATE:-}" ] && payload=$(jq -cn --arg d "$SUMMARY_DATE" '{date: $d}')
  mkdir -p .build
  error=$(aws lambda invoke --function-name cafe-summary --cli-binary-format raw-in-base64-out \
    --payload "$payload" --query FunctionError --output text "$out")
  cat "$out"; echo
  [ "$error" = None ] || die "the summary function failed: $error"
  date=$(jq -r .date "$out")
  local row
  row=$(aws dynamodb get-item --table-name cafe-summaries \
    --key "$(jq -cn --arg id "DATE#$date" '{summaryId: {S: $id}}')" --output json)
  [ "$(jq -r '.Item.summaryId.S // empty' <<<"$row")" = "DATE#$date" ] || die "no DATE#$date row was written"
  log "Row DATE#$date is in cafe-summaries. Check the admin inbox for the email."
}

monitoring() { deploy_stack monitoring infra/monitoring.yaml; }

layer5() {
  step "Layer 5: pipeline and monitoring"
  stack_exists cafe-events || die "deploy layer3 first"
  deploy_stack pipeline infra/pipeline.yaml
  monitoring
  local arn status
  arn=$(require_export cafe-github-connection-arn)
  status=$(aws codeconnections get-connection --connection-arn "$arn" \
    --query Connection.ConnectionStatus --output text)
  log "GitHub connection cafe-github is $status"
  if [ "$status" != AVAILABLE ]; then
    log "Approve it once: AWS console > Developer Tools > Settings > Connections > cafe-github > Update pending connection."
    log "Then run: aws codepipeline start-pipeline-execution --region $REGION --name cafe-pipeline"
  fi
}

[ $# -eq 1 ] || usage
case $1 in layer1|layer2|layer3|layer4|layer5|monitoring|edge|all) ;; *) usage ;; esac
need aws jq git npm
show_account
if [ "$1" = all ] && ! stack_exists cafe-events && [ -z "${ADMIN_EMAIL:-}" ]; then
  die "set ADMIN_EMAIL before running all"
fi
if [ "${CAFE_YES:-}" != 1 ]; then
  printf 'Deploy "%s" to this account? Running resources cost money. Type yes: ' "$1"
  read -r answer
  [ "$answer" = yes ] || die "not confirmed"
fi
started=$(date +%s)
if [ "$1" = edge ]; then
  # Only the edge stack, for example to change the API throttling limits.
  stack_exists cafe-edge || die "deploy layer2 first"
  deploy_edge
elif [ "$1" = all ]; then
  layer1; layer2; layer3; layer4; layer5
else
  "$1"
fi
log "Done in $(( $(date +%s) - started )) seconds"
