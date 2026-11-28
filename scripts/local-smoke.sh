#!/bin/bash
# Phase A checkpoint against the local docker compose stack.
# Start it first: docker compose up --build -d --wait
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

ORDER_URL=${ORDER_URL:-http://127.0.0.1:18432}
MENU_URL=${MENU_URL:-http://127.0.0.1:18433}
# A new student each run, so the script can be run again and again.
STUDENT="smoke-student-$(date +%s)-$$"
STAFF="smoke-staff"
passed=0
failed=0

command -v jq >/dev/null || { echo "jq is required" >&2; exit 1; }

check() { # check <description> <expected> <actual>
  if [ "$2" = "$3" ]; then
    passed=$((passed + 1)); echo "PASS  $1 (got $3)"
  else
    failed=$((failed + 1)); echo "FAIL  $1 (expected $2, got $3)"
  fi
}

# call <student|staff|none> <method> <url> [json]  sets STATUS and BODY
call() {
  local who=$1 method=$2 url=$3 data=${4:-}
  local args=(-sS --max-time 10 -X "$method" -w '\n%{http_code}')
  case $who in
    student) args+=(-H "x-test-user: $STUDENT" -H "x-test-email: smoke@rub.edu.bt") ;;
    staff) args+=(-H "x-test-user: $STAFF" -H "x-test-groups: staff") ;;
  esac
  [ -n "$data" ] && args+=(-H 'content-type: application/json' -d "$data")
  local out
  out=$(curl "${args[@]}" "$url") || out=$'\n000'
  STATUS=${out##*$'\n'}
  BODY=${out%$'\n'*}
  echo "      $method ${url#http://} as $who -> $STATUS $BODY" | cut -c1-220
}

set_status() { # set_status <who> <orderId> <status>
  call "$1" PATCH "$ORDER_URL/api/orders/$2/status" "{\"status\":\"$3\"}"
}

stored_status() { # the status of an order as the student sees it
  curl -sS -H "x-test-user: $STUDENT" "$ORDER_URL/api/orders/mine" |
    jq -r --arg id "$1" '.orders[] | select(.orderId == $id) | .status'
}

echo "== 1. Health and menu"
call none GET "$MENU_URL/health";  check "menu-service is healthy" 200 "$STATUS"
call none GET "$ORDER_URL/health"; check "order-service is healthy" 200 "$STATUS"
if ! docker compose exec -T menu-service node scripts/seed-menu.js; then
  echo "FAIL  could not seed the menu" >&2; exit 1
fi
call student GET "$MENU_URL/api/menu"; check "student can read the menu" 200 "$STATUS"
price=$(jq -r '.items[] | select(.itemId == "ema-datshi-rice") | .priceNu' <<<"$BODY")
check "seeded price of Ema Datshi" 80 "$price"
call none GET "$ORDER_URL/api/orders/mine"; check "no identity is rejected" 401 "$STATUS"
call student POST "$MENU_URL/api/menu" '{"name":"Free food","priceNu":1}'
check "student cannot edit the menu" 403 "$STATUS"

echo "== 2. Place an order; the price must come from the server"
ORDER='{"items":[{"itemId":"ema-datshi-rice","qty":2,"priceNu":1}],"totalNu":2}'
call student POST "$ORDER_URL/api/orders" "$ORDER"; check "order 1 is accepted" 201 "$STATUS"
first=$(jq -r .orderId <<<"$BODY")
code=$(jq -r .pickupCode <<<"$BODY")
check "pickup code has the A-000 format" yes "$([[ $code =~ ^A-[0-9]{3}$ ]] && echo yes || echo "no: $code")"
call student GET "$ORDER_URL/api/orders/mine"
check "stored unit price ignores the request" 80 "$(jq -r '.orders[0].items[0].priceNu' <<<"$BODY")"
check "stored total is 2 x 80" 160 "$(jq -r '.orders[0].totalNu' <<<"$BODY")"
check "new order is Placed" Placed "$(jq -r '.orders[0].status' <<<"$BODY")"

echo "== 3. Place 3 more; the 4th open order must be rejected"
ONE='{"items":[{"itemId":"suja","qty":1}]}'
call student POST "$ORDER_URL/api/orders" "$ONE"; check "order 2 is accepted" 201 "$STATUS"
second_code=$(jq -r .pickupCode <<<"$BODY")
check "pickup numbers count up" "$((10#${code#A-} + 1))" "$((10#${second_code#A-}))"
call student POST "$ORDER_URL/api/orders" "$ONE"; check "order 3 is accepted" 201 "$STATUS"
call student POST "$ORDER_URL/api/orders" "$ONE"; check "order 4 is rejected" 409 "$STATUS"
call student GET "$ORDER_URL/api/orders/mine"
check "student has exactly 3 orders" 3 "$(jq '.orders | length' <<<"$BODY")"
check "orders are newest first, so order 1 is last" "$first" "$(jq -r '.orders[-1].orderId' <<<"$BODY")"

echo "== 4. Students cannot use staff routes"
set_status student "$first" Preparing; check "student cannot change status" 403 "$STATUS"
call student GET "$ORDER_URL/api/orders"; check "student cannot list all orders" 403 "$STATUS"
check "order is still Placed" Placed "$(stored_status "$first")"

echo "== 5. Staff move the order forward one step at a time"
call staff GET "$ORDER_URL/api/orders"; check "staff can list today's orders" 200 "$STATUS"
check "today's list includes the order" 1 "$(jq --arg id "$first" '[.orders[] | select(.orderId == $id)] | length' <<<"$BODY")"
set_status staff "$first" Ready;     check "skipping Placed to Ready is refused" 409 "$STATUS"
set_status staff "$first" Preparing; check "Placed to Preparing" 200 "$STATUS"
set_status staff "$first" Placed;    check "going back to Placed is refused" 409 "$STATUS"
set_status staff "$first" Collected; check "skipping Preparing to Collected is refused" 409 "$STATUS"
set_status staff "$first" Ready;     check "Preparing to Ready" 200 "$STATUS"
check "student sees Ready" Ready "$(stored_status "$first")"
set_status staff "$first" Preparing; check "going back to Preparing is refused" 409 "$STATUS"
set_status staff "$first" Ready;     check "repeating Ready is refused" 409 "$STATUS"
call student POST "$ORDER_URL/api/orders" "$ONE"; check "a Ready order still counts as open" 409 "$STATUS"
set_status staff "$first" Collected; check "Ready to Collected" 200 "$STATUS"
set_status staff "$first" Ready;     check "going back from Collected is refused" 409 "$STATUS"
check "final status is Collected" Collected "$(stored_status "$first")"
set_status staff no-such-order Preparing; check "unknown order is not found" 404 "$STATUS"
call student POST "$ORDER_URL/api/orders" "$ONE"; check "a new order is allowed after collection" 201 "$STATUS"

echo "== 6. 10 simultaneous orders from one new student"
burst_user="$STUDENT-burst"
codes=$(for _ in 1 2 3 4 5 6 7 8 9 10; do
  curl -sS --max-time 20 -o /dev/null -w '%{http_code}\n' -X POST -H "x-test-user: $burst_user" \
    -H 'content-type: application/json' -d "$ONE" "$ORDER_URL/api/orders" &
done; wait)
check "accepted in the burst" 3 "$(grep -c '^201$' <<<"$codes")"
check "rejected in the burst" 7 "$(grep -c '^409$' <<<"$codes")"

echo
echo "Result: $passed passed, $failed failed"
[ "$failed" -eq 0 ]
