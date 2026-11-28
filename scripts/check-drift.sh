#!/bin/bash
# Has anything been changed outside CloudFormation? Changes nothing.
#   scripts/check-drift.sh              every cafe stack that is deployed
#   scripts/check-drift.sh events edge  only these
# Exit code 1 means real drift (see scripts/lib/check_drift.py for the one false
# result that is checked again).
# shellcheck source=lib/common.sh
source "$(dirname "$0")/lib/common.sh"
need aws cfn-lint
cd "$ROOT" || exit 1
show_account
# The Python that cfn-lint is installed in can read CloudFormation YAML.
python=$(head -1 "$(command -v cfn-lint)" | cut -c3-)
"$python" scripts/lib/check_drift.py "$@"
