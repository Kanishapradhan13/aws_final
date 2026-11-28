# Shared by the AWS scripts. Source it; do not run it.
# Written for bash 3.2, which is what macOS ships.
set -euo pipefail

REGION=us-east-1
export AWS_REGION=$REGION AWS_DEFAULT_REGION=$REGION AWS_PAGER=""
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)

log()  { printf '%s  %s\n' "$(date '+%H:%M:%S')" "$*"; }
step() { printf '\n%s  == %s\n' "$(date '+%H:%M:%S')" "$*"; }
die()  { printf '%s  ERROR: %s\n' "$(date '+%H:%M:%S')" "$*" >&2; exit 1; }

need() { local t; for t in "$@"; do command -v "$t" >/dev/null || die "$t is not installed"; done; }

# Refuse to act on anything that is not ours by name.
require_cafe() { case $1 in cafe-*) ;; *) die "refusing to touch '$1': the name does not start with cafe-" ;; esac; }

# Show which account is in use. Set CAFE_ACCOUNT_ID to insist on one.
show_account() {
  ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text) || die "no working AWS credentials"
  local arn
  arn=$(aws sts get-caller-identity --query Arn --output text)
  log "AWS account $ACCOUNT_ID, region $REGION, as $arn"
  if [ -n "${CAFE_ACCOUNT_ID:-}" ] && [ "$CAFE_ACCOUNT_ID" != "$ACCOUNT_ID" ]; then
    die "expected account $CAFE_ACCOUNT_ID"
  fi
}

# The stack's status, or NONE when it does not exist. Other errors stop the script.
stack_status() {
  local out
  if out=$(aws cloudformation describe-stacks --stack-name "$1" --query 'Stacks[0].StackStatus' --output text 2>&1); then
    echo "$out"
  else
    case $out in
      *"does not exist"*) echo NONE ;;
      *) die "could not read stack $1: $out" ;;
    esac
  fi
}

stack_exists() { local s; s=$(stack_status "$1") || exit 1; [ "$s" != NONE ]; }

# Stop if a stack with our name was not created by this project.
require_ours() {
  require_cafe "$1"
  local tag
  tag=$(aws cloudformation describe-stacks --stack-name "$1" \
    --query "Stacks[0].Tags[?Key=='Project'].Value | [0]" --output text)
  [ "$tag" = cafe ] || die "stack $1 is not tagged Project=cafe; leaving it alone"
}

# The value of a CloudFormation export, or nothing.
# The output must be JSON: with text output the CLI runs the query on each page
# of results separately, and past 100 exports that adds stray "None" lines.
export_value() {
  local v
  v=$(aws cloudformation list-exports --query "Exports[?Name=='$1'].Value | [0]" --output json) || die "could not list exports"
  jq -j '. // empty' <<<"$v"
}

require_export() {
  local v
  v=$(export_value "$1")
  [ -n "$v" ] || die "export $1 not found: deploy the earlier layer first"
  printf '%s' "$v"
}

show_failures() {
  log "Failed events for $1:"
  aws cloudformation describe-stack-events --stack-name "$1" --max-items 30 \
    --query "StackEvents[?contains(ResourceStatus,'FAILED')].[LogicalResourceId,ResourceStatusReason]" \
    --output text >&2 || true
}

# deploy_stack <short name> <template file> [Key=Value ...]
# Parameters that are not given keep their current value.
deploy_stack() {
  local name=cafe-$1 template=$2 status bucket
  shift 2
  status=$(stack_status "$name")
  if [ "$status" != NONE ]; then
    require_ours "$name"
    # A stack whose first creation failed cannot be updated, only recreated.
    if [ "$status" = ROLLBACK_COMPLETE ]; then
      log "$name never finished creating; deleting it before trying again"
      aws cloudformation delete-stack --stack-name "$name"
      aws cloudformation wait stack-delete-complete --stack-name "$name"
    fi
  fi

  local args
  args=(--stack-name "$name" --template-file "$template" --tags Project=cafe
        --capabilities CAPABILITY_NAMED_IAM CAPABILITY_AUTO_EXPAND --no-fail-on-empty-changeset)
  bucket=$(export_value cafe-code-bucket)
  [ -n "$bucket" ] && args+=(--s3-bucket "$bucket" --s3-prefix templates)
  [ $# -gt 0 ] && args+=(--parameter-overrides "$@")

  step "Deploying $name"
  if ! aws cloudformation deploy "${args[@]}"; then
    show_failures "$name"
    die "$name did not deploy"
  fi
  log "$name is $(stack_status "$name")"
}
