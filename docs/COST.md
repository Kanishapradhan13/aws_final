# Daily cost estimate

Worked out from the templates in `infra/`, with us-east-1 on-demand prices read from the AWS Price List API on 2026-11-28. It is an estimate, not a bill. Free tiers are ignored unless stated, because the account is shared.

## A normal day (night stop on, about 2 pushes, light class use)

| Item | From the template | Calculation | Per day |
| --- | --- | --- | --- |
| Application Load Balancer | `alb`: 1 ALB, running 24 h | 24 h × $0.0225, plus about 0.1 LCU × $0.008 × 24 | $0.56 |
| Fargate (ARM) | `compute`: 2 services × 1 task, 0.25 vCPU, 0.5 GB, 07:00 to 22:00 | 30 task-hours × (0.25 × $0.03238 + 0.5 × $0.00356) | $0.30 |
| Public IPv4 addresses | `compute`: `AssignPublicIp: ENABLED` | 30 task-hours × $0.005 | $0.15 |
| CloudWatch alarms | `monitoring`: 6 alarms over 12 metrics, plus about 4 made by auto scaling | 16 × $0.10 a month | $0.05 |
| CloudTrail | `monitoring`: 1 trail, management events, logs kept 30 days | first copy of management events is free; S3 storage and about 300 uploads a day | under $0.01 |
| Parameter Store | `data`, `events`: 5 standard parameters | standard parameters and standard throughput are free | $0.00 |
| Logs | 7 day retention | about 0.05 GB × $0.50 | $0.03 |
| Pipeline and builds | `pipeline`: V2, ARM small | per push (first run measured) about 10 action-minutes × $0.002 and 2 build-minutes × $0.0034 = $0.03 | $0.06 |
| Requests and data | HTTP and WebSocket APIs, DynamoDB, Lambda, SQS, Pipes, SNS, S3, ECR, KMS | about 50,000 API calls and 500 orders | $0.10 |
| **Total** | | | **about $1.30** |

**Menu photos** add almost nothing: a resized photo is about 50 KB, so even 500 of them are 25 MB, under $0.001 a month in S3. Uploads and reads are a few thousand requests at most (well under $0.01 a day), and the CloudFront Function is within its free allowance of 2 million runs a month. The total above is unchanged.

CloudFront, Cognito (Lite), Lambda, SQS and SNS email are expected to stay within their free allowances at this scale. EventBridge Scheduler costs nothing noticeable at one run a day. The free copy of management events applies to one trail per region: no trail existed in us-east-1 when this was written, and if someone else in the shared account adds one, a second copy is charged at $2.00 per 100,000 events. A fourth or later CloudWatch dashboard in the account adds $3 a month.

## Other situations

| Situation | Per day |
| --- | --- |
| Night stop removed (tasks run 24 h) | about $1.55 |
| Both services held at 4 tasks from 07:00 to 22:00 (worst case) | about $2.60 |
| Deployed but idle, night stop on | about $1.10 |
| After `scripts/teardown.sh` | $0 (only `cafe-budgets` remains, which is free) |

## Against the budget

- Left running for 30 days: **about $39** on a normal pattern and about $80 in the worst case. The normal case passes the `cafe-warning` budget of $30; the worst case passes the $60 cap.
- Deploy for a 7 day demo and testing window: about $9 to $18.
- The budgets cover the whole shared account, so other projects' spend counts towards them.

## Saving money

1. **Run `scripts/teardown.sh` when not in use.** `deploy.sh all` rebuilds everything. Data, users and images are lost.
2. **Stop the tasks early** (saves the Fargate and IPv4 lines). Auto scaling would restart them if only the desired count changed, so set the maximum to 0 as well:

   ```sh
   for s in menu order; do
     aws application-autoscaling register-scalable-target --region us-east-1 --service-namespace ecs \
       --scalable-dimension ecs:service:DesiredCount --resource-id service/cafe-cluster/cafe-$s-service \
       --min-capacity 0 --max-capacity 0
   done
   ```

   The 07:00 schedule starts them again.
3. **The ALB cannot be deleted on its own:** `cafe-compute`, `cafe-edge` and `cafe-monitoring` import from `cafe-alb`, and `cafe-pipeline` depends on those. Removing it means deleting those stacks too, which is most of a teardown.
