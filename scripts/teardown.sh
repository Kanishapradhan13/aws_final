#!/bin/bash
# Delete the cafe stacks and everything in them, in reverse deployment order.
# All data is lost: orders, menu, users, images, menu photos and the website.
# Every bucket of a stack is emptied just before the stack is deleted, which
# includes the menu photo bucket (cafe-menu-images-*) in cafe-edge.
#
#   scripts/teardown.sh                    keeps the cafe-budgets cost alerts
#   scripts/teardown.sh --include-budgets  removes them too
# shellcheck source=lib/common.sh
source "$(dirname "$0")/lib/common.sh"
need aws jq

STACKS="monitoring pipeline edge events compute alb auth data network"
case ${1:-} in
  "") ;;
  --include-budgets) STACKS="$STACKS budgets" ;;
  *) die "unknown option $1" ;;
esac

show_account
present=""
for short in $STACKS; do
  if stack_exists "cafe-$short"; then
    require_ours "cafe-$short"
    present="$present $short"
  fi
done
[ -n "$present" ] || { log "No cafe stacks to delete."; exit 0; }
log "Stacks to delete, in this order:$present"
printf 'This permanently deletes them and their data. Type "delete cafe" to continue: '
read -r answer || answer=""
[ "$answer" = "delete cafe" ] || die "not confirmed; nothing was deleted"

# The physical names of a stack's resources of one type.
resources() {
  aws cloudformation describe-stack-resources --stack-name "$1" \
    --query "StackResources[?ResourceType=='$2' && ResourceStatus!='DELETE_COMPLETE'].PhysicalResourceId" --output text
}

empty_buckets() {
  local bucket list
  list=$(resources "$1" AWS::S3::Bucket)
  for bucket in $list; do
    [ "$bucket" != None ] || continue
    require_cafe "$bucket"
    if aws s3api head-bucket --bucket "$bucket" >/dev/null 2>&1; then
      log "emptying bucket $bucket"
      aws s3 rm "s3://$bucket" --recursive --only-show-errors
    fi
  done
}

empty_repositories() {
  local repo ids count list
  list=$(resources "$1" AWS::ECR::Repository)
  for repo in $list; do
    [ "$repo" != None ] || continue
    require_cafe "$repo"
    while :; do
      ids=$(aws ecr list-images --repository-name "$repo" --max-items 100 --query imageIds --output json) || break
      count=$(jq 'length' <<<"$ids")
      [ "${count:-0}" -gt 0 ] || break
      log "deleting $count images from $repo"
      aws ecr batch-delete-image --repository-name "$repo" --image-ids "$ids" \
        --query 'length(failures)' --output text | grep -qx 0 || die "could not delete images in $repo"
    done
  done
}

# Stop a trail first, so that it does not keep writing into the bucket being emptied.
stop_trails() {
  local trail list
  list=$(resources "$1" AWS::CloudTrail::Trail)
  for trail in $list; do
    [ "$trail" != None ] || continue
    require_cafe "$trail"
    log "stopping trail $trail"
    aws cloudtrail stop-logging --name "$trail" || log "could not stop $trail; continuing"
  done
}

started=$(date +%s)
for short in $present; do
  name=cafe-$short
  step "Deleting $name"
  stop_trails "$name"
  # Tried twice: a log file already on its way can land in a bucket just emptied.
  for attempt in 1 2; do
    # Emptied just before deletion, so the pipeline (deleted first) cannot refill them.
    empty_buckets "$name"
    empty_repositories "$name"
    aws cloudformation delete-stack --stack-name "$name"
    aws cloudformation wait stack-delete-complete --stack-name "$name" && break
    show_failures "$name"
    [ "$attempt" = 1 ] || die "$name was not deleted. Fix the cause and run this script again."
    log "trying $name once more"
  done
  log "$name deleted"
done

# Revisions registered by the pipeline are not part of any stack.
for family in cafe-menu cafe-order; do
  list=$(aws ecs list-task-definitions --family-prefix "$family" --query taskDefinitionArns --output text)
  for arn in $list; do
    [ "$arn" != None ] || continue
    aws ecs deregister-task-definition --task-definition "$arn" >/dev/null
    log "deregistered ${arn##*/}"
  done
  # A deregistered revision stays listed until it is deleted too.
  list=$(aws ecs list-task-definitions --family-prefix "$family" --status INACTIVE --query taskDefinitionArns --output text)
  for arn in $list; do
    [ "$arn" != None ] || continue
    aws ecs delete-task-definitions --task-definitions "$arn" >/dev/null
    log "deleted ${arn##*/}"
  done
done

step "Left over resources tagged Project=cafe (the list can lag by a few minutes)"
aws resourcegroupstaggingapi get-resources --tag-filters Key=Project,Values=cafe \
  --query 'ResourceTagMappingList[].ResourceARN' --output text | tr '\t' '\n'
log "Done in $(( $(date +%s) - started )) seconds"
