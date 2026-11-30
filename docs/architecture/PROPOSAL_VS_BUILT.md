# Proposal compared with what was built

Compares slides 3 to 7 of the final proposal with the code and the live AWS account on 2026-11-30. Live facts are in [INVENTORY.md](INVENTORY.md); test results are in [../evidence/](../evidence/EVIDENCE.md).

| Verdict | Meaning |
| --- | --- |
| **Proposal was wrong** | The proposal states something that does not hold: inaccurate, inconsistent, or a number we did not reach for a reason it did not foresee |
| **We improved it** | Built differently or added, on purpose |
| **Not built** | Promised and absent, or not achieved or not shown |

## Summary

- **Not built:** X-Ray tracing; the load target as written (4 tasks at 100 users).
- **Partly shown:** a successful college self sign-up on AWS; "95% under 500 ms" holds on the server at 100 users, not as measured from Bhutan, and not at 500 users.
- **Renamed:** every `canteen-` name on slides 5 and 6 is `cafe-`, as slide 4 already says.
- **Added:** photo upload with its own bucket and CloudFront Function, a VPC Link security group, a second subnet and zone shown properly, code and artifact buckets, a budgets stack.
- **Everything else** on slides 3 to 7 was built.

## Slide 3: AWS services

| Proposal | As built | Verdict |
| --- | --- | --- |
| CloudFront + S3 host the website and food photos over HTTPS | Built. Two buckets: website (with 8 bundled photos) and `cafe-menu-images` for uploads, read at `/images/menu/*` through a CloudFront Function | We improved it |
| Cognito: college email sign-in; student and staff groups | Built. Domain check by a pre sign-up Lambda. A successful self sign-up on AWS was never captured | As proposed (proof incomplete) |
| HTTP API: JWT check, throttling, entry through VPC Link | Built: 50 requests a second, burst 100 | As proposed |
| WebSocket API: status to students, new orders to staff | Built | As proposed |
| ECS Fargate + ECR | Built, ARM64, 0.25 vCPU and 0.5 GB | As proposed |
| DynamoDB, 4 tables, on demand | Built | As proposed |
| SQS FIFO + dead-letter queue | Built: 3 receives, then the DLQ | As proposed |
| Lambda, 6 functions: authorizer, connect, disconnect, notifier, summary, signup | All 6 exist | As proposed |
| SNS: daily summary and alarm emails | Built, one confirmed email subscription | As proposed |
| Pipes and Scheduler: stream to SQS; 8 pm Thimphu | Built. The scheduled run was seen in the logs on 2026-11-29 at 20:00:19, 11 orders | As proposed |
| CodePipeline + CodeBuild: test, build and deploy on every push | Built, but a push that changes only `docs/**` starts nothing | We improved it |
| CloudFormation + SAM, 9 stacks | 9 application stacks plus `cafe-budgets`: 10 | We improved it |
| CloudWatch: logs, dashboard, 6 alarms | Built. Auto scaling adds 4 alarms of its own | As proposed |
| **X-Ray request tracing** | A switch for an ADOT sidecar exists and is off; the services are not instrumented; no traces | **Not built** |
| IAM, KMS, CloudTrail | IAM roles per component; one single-region trail. KMS only as the AWS managed key on the tables; S3 and ECR use AES-256, queues SQS-managed keys, **SNS is not encrypted** (alarms cannot publish to a topic using the AWS managed SNS key) | Proposal was wrong ("KMS encryption" is broader than what is used) |
| Not used: EKS, RDS, NAT Gateway, Secrets Manager | None declared by any `cafe` stack | As proposed |
| (not listed) | Application Auto Scaling, SSM Parameter Store, AWS Budgets, CodeConnections, CloudFront Function, an Internet Gateway | Proposal was wrong (list incomplete) |

## Slide 4: feasibility and cost

| Proposal | As built | Verdict |
| --- | --- | --- |
| Same account for the final deployment; resources persist | Same shared account, `us-east-1`. The system was deleted and rebuilt once, on purpose, as a test | As proposed |
| No NAT Gateway saves about $1.10 a day | No NAT Gateway | As proposed (saving not measured) |
| Internal ALB about $0.55 a day; delete when idle 2+ days | Estimate $0.56. The load balancer **cannot be deleted on its own**: other stacks import from `cafe-alb`, so it means most of a teardown | Proposal was wrong (the "delete when idle" part) |
| 2 Fargate tasks about $0.60 a day | Estimate $0.30 with the night stop (30 task-hours) | Proposal was wrong (figure matches no night stop) |
| (not listed) public IPv4 addresses | About $0.15 a day for the tasks' public IPs | Proposal was wrong (cost missing) |
| Scale to 0 tasks at 10 pm | Built, and up again at 07:00. Done by Application Auto Scaling scheduled actions, not EventBridge Scheduler. 22:00 observed 2026-11-29; 07:00 observed 2026-11-30 | We improved it (morning start added) |
| Pay per request services near zero | Estimated, within the daily total of about $1.30 ([COST.md](../COST.md)); an estimate, not a bill | As proposed |
| EKS control plane about $2.40 a day | Not used | As proposed (not checked) |
| All resources prefixed `cafe-` | Yes, and tagged `Project=cafe` where the resource takes tags. Names AWS chooses itself: scaling alarms, default VPC objects | As proposed |

## Slide 5: architecture diagram

| Proposal | As built | Verdict |
| --- | --- | --- |
| "All resources prefixed `canteen-`" | `cafe-` | Proposal was wrong (contradicts slide 4) |
| `canteen-vpc` 10.0.0.0/16 | `cafe-vpc` 10.0.0.0/16 | Renamed |
| One public subnet box | Two: `cafe-public-a` 10.0.0.0/24 (us-east-1a) and `cafe-public-b` 10.0.1.0/24 (us-east-1b). A load balancer needs two zones | Proposal was wrong |
| `canteen-alb-sg`, only from VPC Link | `cafe-alb-sg`, port 80 from `cafe-vpclink-sg` | Renamed |
| `canteen-task-sg`, only from ALB | `cafe-task-sg`, port 3000 from `cafe-alb-sg`; outbound 443 only | Renamed |
| (no VPC Link group or node) | `cafe-vpclink-sg` and `cafe-vpclink` with an interface in each subnet | Proposal was wrong (missing) |
| Internet Gateway | `cafe-igw` exists | As proposed |
| Internal ALB with path routing | `/api/menu*` to menu, everything else to order, HTTP on 80 | As proposed |
| menu-service and order-service on Fargate | Services `cafe-menu-service`, `cafe-order-service`, each with a public IP | Renamed |
| ECS Service Auto Scaling, target tracking on CPU | Exists: 1 to 4, 50% | As proposed |
| ECR "canteen images", scan on push | `cafe-menu-service`, `cafe-order-service`, scan on push, keep 5 | Renamed |
| One S3 bucket for website and food photos | Website bucket plus separate photo bucket | We improved it |
| Browser to S3: reads only | Staff browsers also **upload** straight to the photo bucket with a five minute signed form | We improved it |
| `canteen-menu`, `-orders`, `-connections`, `-summaries` | `cafe-` with the same four suffixes | Renamed |
| Connection Lambdas (one icon for three) | Three functions: `cafe-ws-authorizer`, `cafe-ws-connect`, `cafe-ws-disconnect` | As proposed |
| (no sign-up Lambda drawn) | `cafe-signup` | Proposal was wrong (missing, though slide 3 counts it) |
| `canteen-notify.fifo` and DLQ after 3 failed pushes | `cafe-notify.fifo`, `cafe-notify-dlq.fifo` | Renamed |
| order-service uses `canteen-summaries` | Yes, for the pickup counter; the summary Lambda writes the daily row | As proposed |
| X-Ray via ADOT sidecar | Absent | Not built |
| KMS (default encryption) | See slide 3 | Proposal was wrong |
| CodePipeline, CodeBuild, CloudFormation, CloudWatch, CloudTrail, IAM, SSM | Built | As proposed |
| Path: CloudFront, API Gateway, VPC Link, ALB, Fargate; Streams, Pipes, FIFO, notifier, screen | The same | As proposed |

## Slide 6: live notifications

| Proposal | As built | Verdict |
| --- | --- | --- |
| 1. Browser opens a WebSocket with the Cognito token | In the query string; stage logging is off so it is not recorded | As proposed |
| 2. Lambda authorizer on `$connect` | Built | As proposed |
| 3. connectionId, userId, role saved | Saved with a 2 hour expiry | As proposed |
| 4. "order-service makes ONE write to DynamoDB" | One write to `cafe-orders` per order or status change. Creating an order **also** updates the pickup counter in `cafe-summaries` | Proposal was wrong (imprecise) |
| 5. Streams, Pipes, SQS FIFO by orderId | Built; Pipes passes INSERT and MODIFY | As proposed |
| 6. Notifier pushes `order.status` to the student | Also to staff, and `order.created` to staff; changes that are not status changes are ignored | We improved it |
| 7. Green banner, sound, browser notification | Built. The banner was measured at 825 to 1,333 ms after the staff click. The browser notification appears only with permission and the tab in the background; it was not captured in a test on AWS | As proposed |
| Fallback: poll `/orders/mine` every 15 s | Built; the staff board polls `/orders` the same way | We improved it |
| Under 2 seconds | Met in the runs above | As proposed |

## Slide 7: expected outcomes

| ID | Proposal | Result | Verdict |
| --- | --- | --- | --- |
| FR1-2 | College email sign-in and online ordering | Ordering shown on AWS. Non-college sign-up rejected; a successful self sign-up was never captured | Built, proof incomplete |
| FR6-7 | Live status and Ready banner with sound | Shown on AWS | As proposed |
| FR10-11 | Staff live board, move through stages | Shown on AWS | As proposed |
| FR13 | Daily summary by email at 8 pm | Scheduled run logged on 2026-11-29 20:00:19. No evidence file records a person confirming the email arrived | Built, delivery unconfirmed |
| NFR1 | **1 to 4 tasks under 100 concurrent users** | **Not met.** 100 realistic users peaked at 19% CPU and stayed at 1 task each. `menu-service` reached **4 tasks at 500 users**; `order-service` reached 3 | **Proposal was wrong** (target not achieved) |
| NFR2 | 95% of requests under 500 ms (CloudWatch) | At 100 users: 21 ms at API Gateway (856 ms seen from Bhutan). At 500 users: 530 ms at API Gateway | Met at 100 users on the server only |
| NFR4 | Delete and rebuild from code | Done: rebuild 22 min 34 s, teardown 39 min | As proposed |
| NFR5 | HTTPS everywhere, Cognito, least privilege, no secrets in GitHub | Public traffic is HTTPS. **Inside the VPC it is HTTP** (VPC Link to ALB to tasks). The rest is built | Proposal was wrong ("everywhere") |
| CI/CD | Push to main tests, builds and deploys | Shown; latest run succeeded | As proposed |

Load figures are from [LOADTEST.md](../LOADTEST.md). A later fix for 502 errors under load was tested with 300 users ([TECHNICAL.md](../TECHNICAL.md)).

## Added, not in slides 3 to 7

| Addition | Why |
| --- | --- |
| Staff photo upload: presigned POST, 2 MB limit, JPEG, PNG or WebP, resize in the browser | Task asked for during the build |
| `cafe-budgets` stack ($30 and $60 monthly alerts) | Shared credits |
| `cafe-code` and `cafe-artifacts` buckets, `cafe-trail-logs` bucket | Needed by SAM packaging, the pipeline and CloudTrail |
| CloudFront security headers policy | Browser hardening |
| 07:00 scheduled start | So the site is up each morning |
