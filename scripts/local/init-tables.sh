#!/bin/sh
# Create the four tables and their indexes in DynamoDB Local, as in CLAUDE.md.
# Streams are not needed locally. Safe to run again.
set -eu

# Refuse to run without a local endpoint so this can never touch real AWS.
: "${DYNAMODB_ENDPOINT:?DYNAMODB_ENDPOINT must be set}"

ddb() { aws dynamodb --endpoint-url "$DYNAMODB_ENDPOINT" --no-cli-pager "$@"; }

tries=0
until ddb list-tables >/dev/null 2>&1; do
  tries=$((tries + 1))
  [ "$tries" -lt 30 ] || { echo "DynamoDB Local did not start" >&2; exit 1; }
  sleep 1
done

# create <table> <arguments...>
create() {
  name=$1
  shift
  if ddb describe-table --table-name "$name" >/dev/null 2>&1; then
    echo "$name already exists"
  else
    ddb create-table --table-name "$name" --billing-mode PAY_PER_REQUEST "$@" >/dev/null
    echo "created $name"
  fi
}

create cafe-menu \
  --attribute-definitions AttributeName=itemId,AttributeType=S \
  --key-schema AttributeName=itemId,KeyType=HASH

create cafe-orders \
  --attribute-definitions \
    AttributeName=orderId,AttributeType=S \
    AttributeName=studentId,AttributeType=S \
    AttributeName=orderDate,AttributeType=S \
    AttributeName=createdAt,AttributeType=S \
  --key-schema AttributeName=orderId,KeyType=HASH \
  --global-secondary-indexes \
    'IndexName=byStudent,KeySchema=[{AttributeName=studentId,KeyType=HASH},{AttributeName=createdAt,KeyType=RANGE}],Projection={ProjectionType=ALL}' \
    'IndexName=byDate,KeySchema=[{AttributeName=orderDate,KeyType=HASH},{AttributeName=createdAt,KeyType=RANGE}],Projection={ProjectionType=ALL}'

create cafe-connections \
  --attribute-definitions \
    AttributeName=connectionId,AttributeType=S \
    AttributeName=userId,AttributeType=S \
    AttributeName=role,AttributeType=S \
  --key-schema AttributeName=connectionId,KeyType=HASH \
  --global-secondary-indexes \
    'IndexName=byUser,KeySchema=[{AttributeName=userId,KeyType=HASH}],Projection={ProjectionType=ALL}' \
    'IndexName=byRole,KeySchema=[{AttributeName=role,KeyType=HASH}],Projection={ProjectionType=ALL}'

ttl=$(ddb describe-time-to-live --table-name cafe-connections \
  --query TimeToLiveDescription.TimeToLiveStatus --output text)
if [ "$ttl" != "ENABLED" ]; then
  ddb update-time-to-live --table-name cafe-connections \
    --time-to-live-specification Enabled=true,AttributeName=expiresAt >/dev/null
  echo "enabled TTL on cafe-connections"
fi

create cafe-summaries \
  --attribute-definitions AttributeName=summaryId,AttributeType=S \
  --key-schema AttributeName=summaryId,KeyType=HASH

ddb list-tables --output text
