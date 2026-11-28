#!/bin/bash
# Validate every template. Creates nothing: cfn-lint and the project checks run
# locally, and "sam validate" and "validate-template" are free read-only calls.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
export AWS_REGION=us-east-1 SAM_CLI_TELEMETRY=0
failed=0

templates=""
for t in infra/*.yaml; do
  case $t in */buildspec*) ;; *) templates="$templates $t" ;; esac
done
step() { # step <label> <command...>
  local label=$1 output
  shift
  if output=$("$@" 2>&1); then
    echo "PASS  $label"
  else
    echo "FAIL  $label"
    failed=$((failed + 1))
  fi
  if [ -n "$output" ]; then
    while IFS= read -r line; do echo "        $line"; done <<<"$output"
  fi
}

echo "== cfn-lint $(cfn-lint --version)"
for t in $templates; do step "cfn-lint $t" cfn-lint "$t"; done

echo "== sam validate --lint ($(sam --version))"
for t in $templates; do step "sam validate $t" sam validate --lint --region "$AWS_REGION" --template-file "$t"; done

echo "== aws cloudformation validate-template"
for t in $templates; do
  # The API takes a template body of at most 51,200 bytes.
  step "validate-template $t ($(wc -c <"$t" | tr -d ' ') bytes)" aws cloudformation validate-template \
    --region "$AWS_REGION" --template-body "file://$t" --output text --query 'Description'
done

echo "== project rules (tags, deletion policy, IAM, exports, account ids)"
# Use the Python that cfn-lint is installed in.
python=$(head -1 "$(command -v cfn-lint)" | cut -c3-)
step "check-templates" "$python" scripts/lib/check-templates.py

echo
echo "Validation finished: $failed failure(s)"
[ "$failed" -eq 0 ]
