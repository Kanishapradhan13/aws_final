#!/bin/bash
# Create (or reset) one student and one staff user. Reads from the environment:
#   STUDENT_EMAIL STUDENT_PASSWORD STAFF_EMAIL STAFF_PASSWORD
# Passwords are never written to disk or put on a command line. To type them
# without leaving them in your shell history:
#   read -rs STUDENT_PASSWORD && export STUDENT_PASSWORD
# shellcheck source=lib/common.sh
source "$(dirname "$0")/lib/common.sh"
need aws
: "${STUDENT_EMAIL:?set STUDENT_EMAIL}" "${STUDENT_PASSWORD:?set STUDENT_PASSWORD}"
: "${STAFF_EMAIL:?set STAFF_EMAIL}" "${STAFF_PASSWORD:?set STAFF_PASSWORD}"
show_account
pool=$(require_export cafe-user-pool-id)

# create_user <email> <name of the password variable> <group>
create_user() {
  local email=$1 variable=$2 group=$3 out
  if out=$(aws cognito-idp admin-get-user --user-pool-id "$pool" --username "$email" 2>&1); then
    log "$email already exists"
  else
    case $out in
      *UserNotFoundException*) ;;
      *) die "could not look up $email: $out" ;;
    esac
    aws cognito-idp admin-create-user --user-pool-id "$pool" --username "$email" \
      --user-attributes Name=email,Value="$email" Name=email_verified,Value=true \
      --message-action SUPPRESS >/dev/null
    log "created $email"
  fi
  # printf is built into the shell, so the password is never a process argument;
  # the CLI reads it from stdin.
  printf '%s' "${!variable}" |
    aws cognito-idp admin-set-user-password --user-pool-id "$pool" --username "$email" \
      --permanent --password file:///dev/stdin
  aws cognito-idp admin-add-user-to-group --user-pool-id "$pool" --username "$email" --group-name "$group"
  log "$email has a permanent password and is in the $group group"
}

create_user "$STUDENT_EMAIL" STUDENT_PASSWORD student
create_user "$STAFF_EMAIL" STAFF_PASSWORD staff
