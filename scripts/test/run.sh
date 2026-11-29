#!/bin/bash
# Test the AWS scripts without AWS: "aws" and "docker" are replaced by fakes and
# the smoke test runs against a local mock. Nothing is created anywhere.
# Single quotes are deliberate: those strings must not expand here.
# shellcheck disable=SC2016
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
root=$PWD
work=$(mktemp -d)
mock=""
trap 'rm -rf "$work"; [ -z "$mock" ] || kill "$mock" 2>/dev/null' EXIT
python=$(head -1 "$(command -v cfn-lint)" | cut -c3-)

mkdir -p "$work/bin"
printf '#!/bin/sh\nexec "%s" "%s/scripts/test/fake_aws.py" "$@"\n' "$python" "$root" >"$work/bin/aws"
cat >"$work/bin/docker" <<'FAKE'
#!/bin/sh
echo "docker $*" >>"$FAKE_AWS_STATE/calls.log"
[ "$1" = login ] && cat >/dev/null
case "$*" in *menu-repo*--tag*|*--tag*menu*) touch "$FAKE_AWS_STATE/pushed-cafe-menu-service" ;; esac
case "$*" in *--tag*order*) touch "$FAKE_AWS_STATE/pushed-cafe-order-service" ;; esac
exit 0
FAKE
chmod +x "$work/bin/"*
export PATH="$work/bin:$PATH" FAKE_AWS_ROOT="$root"

passed=0 failed=0
check() { # check <description> <command...>
  local what=$1
  shift
  if "$@" >/dev/null 2>&1; then passed=$((passed + 1)); echo "PASS  $what"
  else failed=$((failed + 1)); echo "FAIL  $what"; fi
}
fresh() { export FAKE_AWS_STATE="$work/$1"; mkdir -p "$FAKE_AWS_STATE"; : >"$FAKE_AWS_STATE/calls.log"; }
stacks() { jq -r 'keys | join(" ")' "$FAKE_AWS_STATE/stacks.json"; }
calls() { grep -c -- "$1" "$FAKE_AWS_STATE/calls.log"; }
param() { jq -r --arg s "$1" --arg k "$2" '.[$s].params[$k] // ""' "$FAKE_AWS_STATE/stacks.json"; }
deploy() { CAFE_YES=1 scripts/deploy.sh "$@" >"$FAKE_AWS_STATE/out.log" 2>&1; }

echo "== deploy.sh"
fresh deploy
check "refuses all without ADMIN_EMAIL" test "$(deploy all; echo $?)" = 1
check "and deploys nothing" test ! -e "$FAKE_AWS_STATE/stacks.json"
check "says no when not confirmed" bash -c '! echo no | scripts/deploy.sh layer1'
export ADMIN_EMAIL=admin@example.invalid
check "all layers deploy in an order that satisfies every import" deploy all
cp "$FAKE_AWS_STATE/out.log" "$work/first-run.log"
check "nine stacks exist" test "$(stacks)" = "cafe-alb cafe-auth cafe-compute cafe-data cafe-edge cafe-events cafe-monitoring cafe-network cafe-pipeline"
check "compute ran twice: repositories first, then services" test "$(calls 'deploy --stack-name cafe-compute')" = 2
check "services end up enabled" test "$(param cafe-compute DeployServices)" = true
check "images are tagged with the commit id" bash -c "[[ $(param cafe-compute ImageTag) == $(git rev-parse HEAD)* ]]"
check "only ARM64 images are built" test "$(calls 'buildx build --platform linux/arm64')" = 2
check "edge receives the WebSocket URL" test "$(param cafe-edge WebSocketUrl)" = fake-cafe-ws-url
check "published config has the real ids and WebSocket URL" jq -e '.config.cognito.clientId == "fake-cafe-user-pool-client-id" and .config.wsUrl == "fake-cafe-ws-url" and (.config | has("devLogin") | not) and .config.pollIntervalMs == 15000' "$FAKE_AWS_STATE/site.json"
check "the photo list matches the photos uploaded, and the notes are left out" jq -e '([.files[] | select(startswith("images/") and endswith(".jpg")) | ltrimstr("images/")] == .photos) and (.files | index("images/index.json") != null and index("images/README.md") == null)' "$FAKE_AWS_STATE/site.json"
check "config.local.json is not uploaded" jq -e '.files | index("config.local.json") == null and index("index.html") != null' "$FAKE_AWS_STATE/site.json"
: >"$FAKE_AWS_STATE/calls.log"
unset ADMIN_EMAIL
check "a second run of all succeeds without ADMIN_EMAIL" deploy all
check "and never switches the services off" test "$(calls 'DeployServices=false')" = 0
check "and keeps the admin email" test "$(param cafe-events AdminEmail)" = admin@example.invalid
check "and does not push the same images again" test "$(calls 'buildx build')" = 0
check "layer4 passes a chosen date" env SUMMARY_DATE=2026-02-03 CAFE_YES=1 scripts/deploy.sh layer4
: >"$FAKE_AWS_STATE/calls.log"
check "edge changes the throttle limits" env THROTTLE_RATE=200 THROTTLE_BURST=400 CAFE_YES=1 scripts/deploy.sh edge
check "and deploys only the edge stack" test "$(calls 'cloudformation deploy')" = 1
check "with the new limits" test "$(param cafe-edge ThrottleRateLimit)/$(param cafe-edge ThrottleBurstLimit)" = 200/400
check "an unknown layer is rejected" bash -c '! CAFE_YES=1 scripts/deploy.sh layer9'
check "a wrong account stops the script" bash -c '! CAFE_ACCOUNT_ID=111111111111 CAFE_YES=1 scripts/deploy.sh layer1'
jq '."cafe-network".tag = "someone-else"' "$FAKE_AWS_STATE/stacks.json" >"$work/t" && cp "$work/t" "$FAKE_AWS_STATE/stacks.json"
check "a same-named stack without our tag is left alone" bash -c '! CAFE_YES=1 scripts/deploy.sh layer1'
jq 'del(."cafe-network".tag)' "$FAKE_AWS_STATE/stacks.json" >"$work/t" && cp "$work/t" "$FAKE_AWS_STATE/stacks.json"

echo "== teardown.sh"
: >"$FAKE_AWS_STATE/calls.log"
check "without the exact phrase nothing happens" bash -c '! echo yes | scripts/teardown.sh'
check "no delete or empty call was made" test "$(grep -cE 'delete-stack |s3 rm|batch-delete' "$FAKE_AWS_STATE/calls.log")" = 0
check "with the phrase every stack is deleted in a valid order" bash -c 'echo "delete cafe" | scripts/teardown.sh'
check "no stacks remain" test "$(stacks)" = ""
check "five buckets were emptied" test "$(calls 's3 rm s3://cafe-')" = 5
check "the menu photo bucket is emptied before its stack is deleted" bash -c 'a=$(grep -n "s3 rm s3://cafe-menu-images-x" "$0" | head -1 | cut -d: -f1); b=$(grep -n "delete-stack --stack-name cafe-edge" "$0" | head -1 | cut -d: -f1); [ -n "$a" ] && [ -n "$b" ] && [ "$a" -lt "$b" ]' "$FAKE_AWS_STATE/calls.log"
check "the trail is stopped before its bucket is emptied" bash -c 'a=$(grep -n "cloudtrail stop-logging --name cafe-trail" "$0" | head -1 | cut -d: -f1); b=$(grep -n "s3 rm s3://cafe-trail-logs" "$0" | head -1 | cut -d: -f1); [ -n "$a" ] && [ "$a" -lt "$b" ]' "$FAKE_AWS_STATE/calls.log"
check "both repositories were emptied" test "$(calls 'batch-delete-image')" = 2
check "task definitions were deregistered" test "$(calls 'deregister-task-definition')" = 2
check "and the inactive revisions deleted" test "$(calls 'delete-task-definitions')" = 2
check "budgets are not touched by default" test "$(calls 'cafe-budgets')" = 0
check "running it again is harmless" scripts/teardown.sh

echo "== teardown.sh when a deletion fails"
fresh retry
ADMIN_EMAIL=admin@example.invalid deploy all
: >"$FAKE_AWS_STATE/calls.log"
check "a deletion that fails once is retried and succeeds" bash -c 'echo "delete cafe" | FAKE_AWS_DELETE_FAILS_ONCE=cafe-monitoring scripts/teardown.sh'
check "the bucket was emptied again before the retry" test "$(calls 's3 rm s3://cafe-trail-logs')" = 2
check "no stacks remain after the retry" test "$(stacks)" = ""
fresh stuck
ADMIN_EMAIL=admin@example.invalid deploy all
check "a deletion that keeps failing stops the run" bash -c '! echo "delete cafe" | FAKE_AWS_DELETE_ALWAYS_FAILS=cafe-monitoring scripts/teardown.sh'
check "and the other stacks are left in place" test "$(stacks | wc -w | tr -d ' ')" = 9

echo "== check-drift.sh"
fresh drift
ADMIN_EMAIL=admin@example.invalid deploy all
drift() { scripts/check-drift.sh "$@" >"$FAKE_AWS_STATE/drift.log" 2>&1; }
says() { grep -q -- "$1" "$FAKE_AWS_STATE/drift.log"; }
check "the schedule reported as DELETED is not counted as drift" drift
check "it was looked up in the cafe-schedules group" test "$(calls 'scheduler get-schedule --group-name cafe-schedules --name cafe-daily-summary')" -ge 1
check "the report explains it" says "exists in group cafe-schedules and matches the template"
check "all nine stacks were checked" says "9 stack(s) checked, 0 drifted"
for case in missing disabled wrong-zone wrong-target; do
  FAKE_SCHEDULE=$case drift events
  check "a $case schedule is real drift" test "$?" = 1
done
check "and the difference is named" says "Target.Arn: expected :function:cafe-summary"
FAKE_SCHEDULE=disabled drift events
check "a disabled schedule says which property differs" says "State: expected ENABLED, found DISABLED"
FAKE_DRIFTED_STACK=cafe-events drift events
check "other drift in the same stack still fails" test "$?" = 1
check "and names the resource" says "NotifyQueue MODIFIED /VisibilityTimeout"
FAKE_DETECTION=DETECTION_FAILED drift events
check "a failed detection is not reported as in sync" test "$?" = 1

echo "== a failed stack stops the run"
fresh broken
check "deploy reports the failure" bash -c '! FAKE_AWS_FAIL_STACK=cafe-data CAFE_YES=1 scripts/deploy.sh layer1'
check "later stacks are not attempted" test "$(calls 'stack-name cafe-auth')" = 0

echo "== create-test-users.sh"
fresh users
echo '{"cafe-auth":{"status":"CREATE_COMPLETE","params":{},"imports":[],"exports":["cafe-user-pool-id"]}}' >"$FAKE_AWS_STATE/stacks.json"
users() { STUDENT_EMAIL=s@rub.edu.bt STUDENT_PASSWORD='S3cret "quoted" $x' STAFF_EMAIL=staff@rub.edu.bt STAFF_PASSWORD=Other-Secret-9 scripts/create-test-users.sh >"$FAKE_AWS_STATE/out.log" 2>&1; }
check "creates both users" users
check "passwords arrive intact and permanent" jq -se '.[0].Password == "S3cret \"quoted\" $x" and .[0].Permanent and .[1].Password == "Other-Secret-9"' "$FAKE_AWS_STATE/passwords.jsonl"
check "passwords never appear on a command line or in output" bash -c '! grep -E "S3cret|Other-Secret" "$FAKE_AWS_STATE/calls.log" "$FAKE_AWS_STATE/out.log"'
check "running again does not create them twice" bash -c "$(declare -f users); users && [ \$(grep -c admin-create-user \"\$FAKE_AWS_STATE/calls.log\") = 2 ]"
check "missing passwords are refused" bash -c '! scripts/create-test-users.sh'

echo "== build-images.sh (the pipeline's build step)"
fresh build
mkdir -p "$work/repo/scripts" && cp scripts/build-images.sh "$work/repo/scripts/"
build() { COMMIT_ID=abc123 MENU_REPO_URI=r.example/cafe-menu-service ORDER_REPO_URI=r.example/cafe-order-service "$work/repo/scripts/build-images.sh"; }
check "builds both images" build
check "writes the menu image definition" jq -e '. == [{"name":"menu-service","imageUri":"r.example/cafe-menu-service:abc123"}]' "$work/repo/imagedefinitions-menu.json"
check "writes the order image definition" jq -e '.[0].name == "order-service" and (.[0].imageUri | endswith("order-service:abc123"))' "$work/repo/imagedefinitions-order.json"
check "pushes ARM64 images tagged with the commit" test "$(calls 'linux/arm64 --provenance=false --push')" = 2
check "stops without a commit id" bash -c '! "$0"' "$work/repo/scripts/build-images.sh"

echo "== smoke.sh against a mock API"
fresh smoke
smoke() { CAFE_URL=http://127.0.0.1:18437 CLIENT_ID=c COGNITO_URL=http://127.0.0.1:18437/cognito STUDENT_EMAIL=s@rub.edu.bt STAFF_EMAIL=staff@rub.edu.bt STAFF_PASSWORD=Correct-Horse-1 THROTTLE_REQUESTS=60 THROTTLE_PARALLEL=20 scripts/smoke.sh; }
start_mock() {
  [ -z "$mock" ] || { kill "$mock"; wait "$mock" 2>/dev/null; }
  MOCK_LIMIT=$1 PORT=18437 node scripts/test/mock-api.js >"$work/mock.log" & mock=$!
  for _ in 1 2 3 4 5 6 7 8 9 10; do grep -q ready "$work/mock.log" && return; sleep 0.3; done
}
start_mock 20
STUDENT_PASSWORD=Correct-Horse-1 smoke >"$work/smoke.log" 2>&1; code=$?
check "all smoke checks pass against a correct API" test "$code" = 0
sed 's/^/      /' "$work/smoke.log"
start_mock 0
check "it fails when nothing is throttled" bash -c "$(declare -f smoke); ! STUDENT_PASSWORD=Correct-Horse-1 smoke"
check "it fails on a wrong password" bash -c "$(declare -f smoke); ! STUDENT_PASSWORD=wrong smoke"

echo
echo "== log of the first full deployment (fake AWS)"
grep -E ' == |Done in' "$work/first-run.log" | sed 's/^/      /'
echo
echo "Result: $passed passed, $failed failed"
[ "$failed" -eq 0 ]
