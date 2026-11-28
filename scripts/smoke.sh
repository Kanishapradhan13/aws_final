#!/bin/bash
# Check the deployed API through CloudFront. Reads from the environment:
#   STUDENT_EMAIL STUDENT_PASSWORD   required
#   STAFF_EMAIL STAFF_PASSWORD       optional: moves the test order to Collected
#   THROTTLE_REQUESTS (600), THROTTLE_PARALLEL (150)
# CAFE_URL, CLIENT_ID and COGNITO_URL replace the values read from AWS.
# shellcheck source=lib/common.sh
source "$(dirname "$0")/lib/common.sh"
need curl jq
: "${STUDENT_EMAIL:?set STUDENT_EMAIL}" "${STUDENT_PASSWORD:?set STUDENT_PASSWORD}"

if [ -z "${CAFE_URL:-}" ] || [ -z "${CLIENT_ID:-}" ]; then
  need aws
  show_account
  CAFE_URL=$(require_export cafe-cloudfront-url)
  CLIENT_ID=$(require_export cafe-user-pool-client-id)
fi
COGNITO_URL=${COGNITO_URL:-https://cognito-idp.$REGION.amazonaws.com/}
passed=0 failed=0

check() { # check <description> <expected> <actual>
  if [ "$2" = "$3" ]; then passed=$((passed + 1)); echo "PASS  $1 (got $3)"
  else failed=$((failed + 1)); echo "FAIL  $1 (expected $2, got $3)"; fi
}

# sign_in <email> <name of the password variable>  prints the ID token.
sign_in() {
  local response
  response=$(CAFE_PASSWORD=${!2} jq -n --arg client "$CLIENT_ID" --arg user "$1" \
    '{ClientId: $client, AuthFlow: "USER_PASSWORD_AUTH", AuthParameters: {USERNAME: $user, PASSWORD: env.CAFE_PASSWORD}}' |
    curl -sS --max-time 20 "$COGNITO_URL" -H 'content-type: application/x-amz-json-1.1' \
      -H 'x-amz-target: AWSCognitoIdentityProviderService.InitiateAuth' --data-binary @-)
  jq -er '.AuthenticationResult.IdToken' <<<"$response" ||
    die "sign in failed for $1: $(jq -r '.message // .__type // "unexpected reply"' <<<"$response")"
}

# call <token or ""> <method> <path> [json]  sets STATUS and BODY.
call() {
  local token=$1 method=$2 path=$3 data=${4:-} out args
  args=(-sS --max-time 30 -X "$method" -w '\n%{http_code}')
  [ -n "$data" ] && args+=(-H 'content-type: application/json' -d "$data")
  # The token goes in through a config stream, so it is not visible in the process list.
  out=$(curl "${args[@]}" -K <([ -z "$token" ] || printf 'header = "authorization: Bearer %s"\n' "$token") "$CAFE_URL$path") || out=$'\n000'
  STATUS=${out##*$'\n'}
  BODY=${out%$'\n'*}
}

log "Testing $CAFE_URL"
echo "== Without a token"
call "" GET /api/menu;   check "GET /api/menu is refused" 401 "$STATUS"
call "" POST /api/orders '{"items":[]}'; check "POST /api/orders is refused" 401 "$STATUS"

echo "== Student"
student=$(sign_in "$STUDENT_EMAIL" STUDENT_PASSWORD)
log "signed in through Cognito"
call "$student" GET /api/menu; check "student reads the menu" 200 "$STATUS"
item=$(jq -r '[.items[]? | select(.available)][0].itemId // empty' <<<"$BODY" 2>/dev/null || true)
[ -n "$item" ] || die "no available menu item. Load the menu: AWS_REGION=$REGION node services/menu/scripts/seed-menu.js"
call "$student" POST /api/orders "$(jq -cn --arg id "$item" '{items: [{itemId: $id, qty: 1}]}')"
check "order is created through CloudFront" 201 "$STATUS"
order=$(jq -r '.orderId // empty' <<<"$BODY" 2>/dev/null || true)
code=$(jq -r '.pickupCode // empty' <<<"$BODY" 2>/dev/null || true)
check "a pickup code is returned" yes "$([[ $code =~ ^A-[0-9]{3,}$ ]] && echo yes || echo "no: $BODY")"
echo "      pickup code ${code:-none}, order ${order:-none}"
call "$student" PATCH "/api/orders/${order:-none}/status" '{"status":"Preparing"}'
check "student is refused on the status route" 403 "$STATUS"

if [ -n "${STAFF_EMAIL:-}" ] && [ -n "${STAFF_PASSWORD:-}" ] && [ -n "$order" ]; then
  echo "== Staff finishes the test order"
  staff=$(sign_in "$STAFF_EMAIL" STAFF_PASSWORD)
  for next in Preparing Ready Collected; do
    call "$staff" PATCH "/api/orders/$order/status" "{\"status\":\"$next\"}"
    check "staff moves the order to $next" 200 "$STATUS"
  done
else
  log "No staff login given: the test order stays open (3 open orders is the limit)."
fi

echo "== Throttling"
total=${THROTTLE_REQUESTS:-600}
parallel=${THROTTLE_PARALLEL:-150}
codes=$({
  printf 'header = "authorization: Bearer %s"\n' "$student"
  i=0
  while [ "$i" -lt "$total" ]; do
    printf 'url = "%s/api/menu"\noutput = "/dev/null"\n' "$CAFE_URL"
    i=$((i + 1))
  done
} | curl -s --max-time 60 --parallel --parallel-immediate --parallel-max "$parallel" -w '%{http_code}\n' -K - || true)
echo "      $total requests, $parallel at a time:"
sort <<<"$codes" | uniq -c | sed 's/^/      /'
check "rapid requests are throttled with 429" yes "$(grep -qx 429 <<<"$codes" && echo yes || echo no)"

echo
echo "Result: $passed passed, $failed failed"
[ "$failed" -eq 0 ]
