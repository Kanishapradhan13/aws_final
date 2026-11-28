#!/bin/bash
# Used by the pipeline: build and push both ARM64 images tagged with the commit
# id, and write the file each ECS deploy action reads. Reads:
#   COMMIT_ID MENU_REPO_URI ORDER_REPO_URI
set -euo pipefail
cd "$(dirname "$0")/.."
: "${COMMIT_ID:?}" "${MENU_REPO_URI:?}" "${ORDER_REPO_URI:?}"

for service in menu order; do
  if [ "$service" = menu ]; then repo=$MENU_REPO_URI; else repo=$ORDER_REPO_URI; fi
  # The base image comes from the ECR Public mirror to avoid Docker Hub rate limits.
  docker buildx build --platform linux/arm64 --provenance=false --push \
    --build-arg NODE_IMAGE=public.ecr.aws/docker/library/node:24-alpine \
    --tag "$repo:$COMMIT_ID" "services/$service"
  printf '[{"name":"%s-service","imageUri":"%s"}]' "$service" "$repo:$COMMIT_ID" \
    >"imagedefinitions-$service.json"
done
