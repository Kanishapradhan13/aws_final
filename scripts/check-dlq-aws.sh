#!/bin/bash
# Layer 3 failure path on the deployed queues: send one message that cannot be
# processed, watch it reach the dead letter queue after 3 receives, wait for the
# cafe-dlq-messages alarm, then delete the message and wait for OK again.
# Takes about 15 minutes. Touches only cafe-notify*.fifo.
# shellcheck source=lib/common.sh
source "$(dirname "$0")/lib/common.sh"
need aws jq
show_account

queue=$(aws sqs get-queue-url --queue-name cafe-notify.fifo --query QueueUrl --output text)
dlq=$(aws sqs get-queue-url --queue-name cafe-notify-dlq.fifo --query QueueUrl --output text)
depth() { aws sqs get-queue-attributes --queue-url "$1" --attribute-names ApproximateNumberOfMessages ApproximateNumberOfMessagesNotVisible \
  --query 'Attributes.[ApproximateNumberOfMessages,ApproximateNumberOfMessagesNotVisible]' --output text | tr '\t' '/'; }
alarm() { aws cloudwatch describe-alarms --alarm-names cafe-dlq-messages --query 'MetricAlarms[0].StateValue' --output text; }

log "redrive policy: $(aws sqs get-queue-attributes --queue-url "$queue" --attribute-names RedrivePolicy --query Attributes.RedrivePolicy --output text)"
[ "$(depth "$dlq")" = 0/0 ] || die "the dead letter queue is not empty before the test"
log "before: queue $(depth "$queue"), dead letter queue $(depth "$dlq"), alarm $(alarm)  (visible/in flight)"

marker="poison-$(date +%s)"
body="{\"this is\": \"not valid JSON\", \"marker\": \"$marker\""
started_ms=$(( $(date +%s) * 1000 ))
id=$(aws sqs send-message --queue-url "$queue" --message-group-id "$marker" --message-deduplication-id "$marker" \
  --message-body "$body" --query MessageId --output text)
log "sent poisoned message $id"

step "Waiting for it to reach the dead letter queue"
for i in $(seq 1 40); do
  d=$(depth "$dlq")
  log "queue $(depth "$queue"), dead letter queue $d"
  case $d in 0/*) [ "$i" -lt 40 ] || die "it never reached the dead letter queue"; sleep 30 ;; *) break ;; esac
done

step "The notifier's attempts"
aws logs filter-log-events --log-group-name /aws/lambda/cafe-notifier --start-time "$started_ms" \
  --filter-pattern "\"$id\"" --query 'events[].message' --output json | jq -r '.[] | rtrimstr("\n")'

step "Waiting for the alarm"
for i in $(seq 1 40); do
  a=$(alarm)
  log "cafe-dlq-messages is $a"
  [ "$a" = ALARM ] && break
  [ "$i" -lt 40 ] || die "the alarm did not reach ALARM"
  sleep 20
done
aws cloudwatch describe-alarms --alarm-names cafe-dlq-messages --query 'MetricAlarms[0].StateReason' --output text
sleep 15
aws cloudwatch describe-alarm-history --alarm-name cafe-dlq-messages --max-records 6 \
  --query 'AlarmHistoryItems[].[Timestamp,HistoryItemType,HistorySummary]' --output text

step "Inspect the dead letter, then delete it"
message=$(aws sqs receive-message --queue-url "$dlq" --visibility-timeout 60 --wait-time-seconds 10 --attribute-names All --output json)
jq -r '.Messages[0] | "message id \(.MessageId)\nreceive count \(.Attributes.ApproximateReceiveCount) (3 by the notifier, then this inspection)\nfrom \(.Attributes.DeadLetterQueueSourceArn)\nbody \(.Body)"' <<<"$message"
[ "$(jq -r '.Messages[0].MessageId' <<<"$message")" = "$id" ] || die "the dead letter is not the test message; leaving it"
aws sqs delete-message --queue-url "$dlq" --receipt-handle "$(jq -r '.Messages[0].ReceiptHandle' <<<"$message")"
log "deleted; queue $(depth "$queue"), dead letter queue $(depth "$dlq")"

step "Waiting for the alarm to clear"
for i in $(seq 1 45); do
  a=$(alarm)
  log "cafe-dlq-messages is $a"
  [ "$a" = OK ] && break
  [ "$i" -lt 45 ] || die "the alarm is still $a"
  sleep 20
done
log "PASS: dead letter after 3 receives, alarm raised and cleared"
