# Campus Cafe Food Ordering System on AWS

DSO303 AWS Cloud Architecture, final project report. College of Science and Technology, Royal University of Bhutan. State as of 2026-11-30.

## 1. Summary

Students sign in, order food for pickup and are told on screen when it is ready ([screenshot](evidence/phase-e-upload/20261129-151948Z-cloudfront-student-ready-by-websocket.png)).
Canteen staff move orders along a live board; an evening summary is published to the admin by email ([staff board](evidence/phase-e-upload/20261129-151948Z-cloudfront-staff-board-websocket.png), [summary run](evidence/phase-f/20261130-031715Z-scheduled-summary-observed.txt)).
It runs on AWS in `us-east-1`, defined by 10 CloudFormation stacks with 127 resources ([inventory](architecture/INVENTORY.md)).
The system was deleted and rebuilt from code in 22 minutes 34 seconds ([evidence](evidence/phase-d2a/20261129-001135Z-rebuild-deploy-all.txt)). The load target was only partly met and X-Ray is not built ([requirements](REQUIREMENTS.md)).
Repository: <https://github.com/Kanishapradhan13/aws_final>

## 2. Problem and objectives

**Problem** (from the project proposal): long queues in short breaks, students arriving late after waiting, and no digital record of orders or sales.

| Objective | Result | Proof |
| --- | --- | --- |
| Sign in with a college email and order online | Ordering works. A full self sign-up was never captured | [A1](REQUIREMENTS.md#accounts-and-access), [browser order](evidence/phase-e-upload/20261129-155727Z-post-pipeline-browser.txt) |
| Live on-screen alert when food is ready | Works. Sound checked locally only | [S8, S9](REQUIREMENTS.md#students) |
| Staff manage orders on a live board | Works | [WebSocket test](evidence/phase-d2a/20261129-001135Z-rebuild-websocket.txt) |
| Admin gets an automatic daily summary | Scheduled run seen. Nobody has recorded receiving the email | [evidence](evidence/phase-f/20261130-031715Z-scheduled-summary-observed.txt) |
| Deployed, auto scaled and monitored | Done. Scaling to 4 needed far more than 100 users | [load test](LOADTEST.md), [dashboard](screenshots/30-console-cloudwatch-dashboard.png) |

**Left out on purpose:** SMS and online payment. Students pay at pickup ([S11](REQUIREMENTS.md#students)).

## 3. Requirements and status

[REQUIREMENTS.md](REQUIREMENTS.md) traces 57 requirements, checked on 2026-11-29. "Met" means an evidence file shows it working.

| Status | Count | Which |
| --- | --- | --- |
| Met | 45 | Most of accounts, ordering, staff, live updates, delivery and platform rules |
| Partial | 8 | A1, S9, D1, D3, O3, G1, G2, G4 |
| Changed | 1 | O7 (encryption) |
| Configured only | 1 | P8 (image and build sizes) |
| Missing | 1 | O5 (X-Ray) |
| Not due yet | 1 | G6 (teardown after the presentation) |

| ID | What is not fully met |
| --- | --- |
| A1 | College self sign-up: rejection of other domains proven, a successful sign-up not captured |
| S9 | Ready sound heard in a local browser only |
| D1 | Daily schedule (see the update below) |
| D3, O3 | Summary and alarm email: SNS counted them delivered, no saved proof that a person received them |
| G1 | 100 users did not scale to 4 tasks |
| G2 | p95 under 500 ms on the server at 100 users, not as measured from Bhutan |
| G4 | The demo from sign-up to banner has not been run end to end |
| O5 | No X-Ray tracing |
| O7 | KMS only on the tables; the SNS topic is not encrypted |

### Seen after that document was written

These do not change the counts above until REQUIREMENTS.md is updated.

| ID | New observation | Proof |
| --- | --- | --- |
| D1 | The scheduled run logged "summary sent" at 20:00:19 Thimphu on 2026-11-29 (11 orders); SNS counted 1 delivery, 0 failures | [evidence](evidence/phase-f/20261130-031715Z-scheduled-summary-observed.txt) |
| P7 | The 07:00 start ran on 2026-11-30; the 22:00 stop had already been seen | [evidence](evidence/phase-f/20261130-031715Z-morning-start-observed.txt) |
| P8 | The keep-5 image rule expired old images; both repositories hold 5 | [evidence](evidence/phase-f/20261130-031841Z-ecr-lifecycle-observed.txt) |
| O4 | All 10 log groups keep 7 days | [evidence](evidence/phase-f/20261130-031841Z-log-retention.txt) |

## 4. Architecture

![Runtime architecture as built](architecture/runtime.png)

Checked against the code and the live account ([inventory](architecture/INVENTORY.md)). The VPC is `10.0.0.0/16` with two public subnets in two Availability Zones and no NAT Gateway ([network evidence](evidence/phase-c1/20261128-184017Z-network-subnets-security-groups.txt)).

### Request flow (numbers 1 to 6)

1. The browser loads the site from CloudFront, which reads a private S3 bucket.
2. `/api/*` goes to an API Gateway HTTP API. It checks the Cognito token and limits the rate (50 a second, burst 100).
3. A VPC Link carries the request to an internal load balancer.
4. `/api/menu*` goes to menu-service; everything else goes to order-service. Both are Fargate tasks.
5. The service reads or writes DynamoDB. Prices always come from the menu table.

Proof: [smoke test](evidence/phase-e-upload/20261129-155727Z-post-pipeline-smoke.txt) (401 without a token, order with pickup code, student refused, 429 under load), [routes and throttle](screenshots/57-cli-api-routes-and-stages.png).

### Live-update flow (numbers 7 to 11)

1. order-service writes `cafe-orders` once.
2. DynamoDB Streams feed EventBridge Pipes, which sends the change to the FIFO queue `cafe-notify.fifo`, grouped by order.
3. The notifier Lambda finds who is connected and pushes through the WebSocket API.
4. Staff get new orders. The student gets status changes and the Ready banner.
5. After 3 failed receives a message goes to the dead-letter queue. If the socket drops, the page polls every 15 seconds.

Proof: [banner 825 ms after the click](evidence/phase-c3/20261128-195828Z-browser-ready-banner-over-websocket.txt) and [1,310 ms after the rebuild](evidence/phase-d2a/20261129-001135Z-rebuild-browser.txt), [orders still accepted with the notifier off](evidence/phase-c3/20261128-195828Z-order-201-while-notifier-off.txt), [dead-letter test](evidence/phase-c3/20261128-195828Z-poison-message-to-dlq-and-alarm.txt), [polling fallback](evidence/phase-d3/20261129-084803Z-polling-fallback.txt).

### Daily-summary flow

1. EventBridge Scheduler runs the summary Lambda at 20:00 Thimphu time.
2. It reads the day's orders by the `byDate` index.
3. It saves totals in `cafe-summaries`. Revenue counts collected orders only.
4. It publishes the text to the SNS topic `cafe-admin`, which emails the admin.

Proof: [totals checked against a second query](evidence/phase-c4/20261128-204418Z-summary-run-1-row-and-publish.txt), [safe to repeat](evidence/phase-c4/20261128-204418Z-summary-run-2-safe-to-repeat.txt), [scheduled run](evidence/phase-f/20261130-031715Z-scheduled-summary-observed.txt), [message text](screenshots/54-cli-summary-result.png).

### Why each service

| Service | Why we use it |
| --- | --- |
| CloudFront and S3 | HTTPS website with no server; buckets stay private |
| Cognito | Sign-in, student and staff groups, tokens the API can check |
| API Gateway HTTP API | Token check and throttling before our code |
| VPC Link and internal ALB | The services are not reachable from the internet ([check](evidence/phase-d2a/20261129-001135Z-security-check-after-fixes.txt)); the ALB routes by path |
| ECS Fargate and ECR | Containers with no cluster servers to manage; EKS has an hourly control plane fee |
| DynamoDB | Data is read by key; pay per request; RDS would run all day |
| Streams and EventBridge Pipes | One write starts the notification without extra code |
| SQS FIFO and dead-letter queue | Keeps changes of one order in sequence; keeps failures |
| Lambda | Short event jobs: sign-up check, WebSocket, notifier, summary |
| API Gateway WebSocket | Sends one student their own update at once; SNS email would need each student to confirm and goes to all subscribers |
| EventBridge Scheduler | Runs the summary in the Thimphu time zone |
| SNS | Admin summary and alarm email only |
| CodePipeline, CodeBuild | Test, build and deploy on push |
| CloudFormation and SAM | Everything can be rebuilt from code |
| CloudWatch, CloudTrail, Parameter Store | Logs, alarms, audit, configuration |

### Proposal and what was built

Full list: [PROPOSAL_VS_BUILT.md](architecture/PROPOSAL_VS_BUILT.md).

| Proposal | Built | Verdict |
| --- | --- | --- |
| X-Ray tracing | Not built | Not built |
| 1 to 4 tasks under 100 users | 1 task at 100 users; menu reached 4 at 500 | Proposal was wrong |
| "HTTPS everywhere" | HTTP inside the VPC | Proposal was wrong |
| `canteen-` names | `cafe-` | Renamed |
| One public subnet | Two, in two zones | Proposal was wrong |
| order-service makes one write | One to `cafe-orders`, plus the pickup counter | Proposal was imprecise |
| One bucket for site and photos | Separate photo bucket with staff upload | We improved it |
| 9 stacks | 9 plus a budgets stack | We improved it |
| (not listed) | 07:00 start, security headers | We improved it |

## 5. Implementation

### Stacks

| Stack | Holds |
| --- | --- |
| `cafe-network` | VPC, subnets, Internet Gateway, route table, security groups |
| `cafe-data` | 4 tables, table-name parameters, code bucket |
| `cafe-auth` | User pool, groups, web client, sign-up Lambda |
| `cafe-alb` | Internal load balancer, target groups, VPC Link |
| `cafe-compute` | Repositories, cluster, roles, 2 services, scaling |
| `cafe-edge` | CloudFront, site and photo buckets, HTTP API |
| `cafe-events` | Pipe, queues, WebSocket API, 5 Lambdas, schedule, SNS |
| `cafe-pipeline` | GitHub connection, pipeline, 2 build projects |
| `cafe-monitoring` | 6 alarms, dashboard, CloudTrail |
| `cafe-budgets` | 2 cost budgets (separate, survives teardown) |

Proof: [stacks](screenshots/20-console-cloudformation-stacks.png), [templates](ARCHITECTURE.md), [validation](evidence/phase-d2b/20261129-073719Z-validate.txt).

### The two services

Node.js 24 and Express, ARM64, 0.25 vCPU and 0.5 GB, read-only container filesystem ([tasks](screenshots/22b-console-ecs-tasks.png), [fixes](evidence/phase-d2a/20261129-001135Z-fixes-deployed.txt)).

- **menu-service:** list the menu; staff add, edit, delete and upload photos ([menu test](evidence/phase-d3/20261129-084005Z-menu-management.txt), [upload test](evidence/phase-e-upload/20261129-155727Z-post-pipeline-upload-test.txt)).
- **order-service:** create orders, list them, move status; at most 3 open orders ([limit test](evidence/phase-d3/20261129-084005Z-open-order-limit.txt)).

An order is one write to the orders table (`services/order/src/orders.js`):

```js
await db.send(new PutCommand({
  TableName: tables.orders,
  Item: order,
  ConditionExpression: 'attribute_not_exists(orderId)',
}));
```

Status moves only one step forward:

```js
UpdateExpression: 'SET #status = :next',
// Fails for a missing order as well as for a wrong current status.
ConditionExpression: '#status = :previous',
```

### The six Lambdas

| Function | Job |
| --- | --- |
| `cafe-signup` | Allow only college domains at sign-up |
| `cafe-ws-authorizer` | Check the token when a socket connects |
| `cafe-ws-connect` / `-disconnect` | Save and delete connections (2 hour expiry) |
| `cafe-notifier` | Push order changes; delete gone connections |
| `cafe-summary` | Build and publish the daily summary |

Proof: [unit tests](evidence/phase-e-upload/20261129-151948Z-local-tests.txt), [stale connection removed](evidence/phase-c3/20261128-195828Z-stale-connection-deleted-after-410.txt).

### Event filter

Only new and changed orders enter the queue (`infra/events.yaml`):

```yaml
FilterCriteria:
  Filters:
    - Pattern: '{"eventName": ["INSERT", "MODIFY"]}'
```

### Frontend

Plain HTML, CSS and JavaScript with no build step: a student page and a staff page ([student menu](evidence/phase-e-upload/20261129-151948Z-aws-student-menu-bundled-photos.png), [staff add item](evidence/phase-e-upload/20261129-151948Z-aws-staff-photo-preview.png)). Staff photos are shrunk to 640 pixels in the browser and sent to a private bucket with a five minute signed form ([upload test](evidence/phase-e-upload/20261129-151948Z-aws-upload-test.txt)).

## 6. Deployment and CI/CD

![Delivery architecture](architecture/delivery.png)

### Pipeline

| Stage | What it does |
| --- | --- |
| Source | A push to `main` on GitHub, through CodeConnections |
| Build | CodeBuild: lint, tests, build ARM64 images, push to ECR tagged with the commit |
| Deploy | Rolling update of both ECS services, then publish the frontend |

Proof: [all stages](screenshots/21-console-codepipeline.png), [first full run](evidence/phase-c5/20261128-205450Z-pipeline-all-stages-succeeded.txt), [build log](evidence/phase-c5/20261128-205450Z-codebuild-logs-build-and-frontend.txt).

A push that only changes `docs/` starts nothing ([evidence](evidence/phase-d1/20261128-214620Z-docs-only-push-did-not-start-pipeline.txt)):

```yaml
Push:
  - Branches:
      Includes: [!Ref BranchName]
    FilePaths:
      Excludes: ['docs/**']
```

### deploy.sh

`scripts/deploy.sh` deploys in five layers: (1) network, data, auth; (2) images, load balancer, services, edge, site; (3) events; (4) summary check; (5) pipeline and monitoring. The pipeline does **not** deploy Lambdas or templates; the script does.

Two steps need a person: approving the GitHub connection and confirming the SNS email ([evidence](evidence/phase-d2a/20261129-001135Z-rebuild-approvals-and-users.txt)).

### Delete and rebuild

| Step | Time | Proof |
| --- | --- | --- |
| `teardown.sh` (one automatic retry) | 2,325 s, about 39 min | [log](evidence/phase-d2a/20261129-001135Z-teardown.txt) |
| Nothing left but budgets (36 resource kinds checked) | | [check](evidence/phase-d2a/20261129-001135Z-nothing-left-after-teardown.txt) |
| `deploy.sh all` | **1,354 s, 22 min 34 s**, no failed events | [log](evidence/phase-d2a/20261129-001135Z-rebuild-deploy-all.txt), [image](screenshots/58-cli-delete-and-rebuild.png) |
| Tests on the rebuilt system | Smoke 10/10, browser 11/11, WebSocket 19/19 | [smoke](evidence/phase-d2a/20261129-001135Z-rebuild-smoke.txt), [browser](evidence/phase-d2a/20261129-001135Z-rebuild-browser.txt), [socket](evidence/phase-d2a/20261129-001135Z-rebuild-websocket.txt) |

The menu, test users, approval and email confirmation are separate steps. Teardown deletes all data and accounts.

**Known deployment risk:** the pipeline updates services outside CloudFormation, so the compute stack still names an older image tag, and the keep-5 rule has since removed that image for order-service. Nothing is broken, but use `deploy.sh` (which pushes a new tag) rather than a bare stack update ([evidence](evidence/phase-f/20261130-031715Z-compute-image-tag.txt)).

## 7. Security

![Network and security view](architecture/security.png)

### Sign-in

Cognito user pool with email sign-in, an address that cannot be changed, and `student` and `staff` groups ([evidence](evidence/phase-c1/20261128-184017Z-user-pool-groups-immutable-email.txt)). MFA is off.

**College rule:** self sign-up is allowed only for `@rub.edu.bt`. A pre sign-up Lambda rejects other domains; accounts created by an administrator pass. Rejection was shown on AWS ([evidence](evidence/phase-c1/20261128-184017Z-signup-non-college-rejected.txt)); a successful self sign-up was not captured.

```js
const pieces = email.split('@');
if (pieces.length !== 2 || !pieces[0]) return false;
return domains.includes(pieces[1].toLowerCase());
```

API Gateway verifies the token. The services then read the user and groups; only `staff` may change status, edit the menu or list all orders ([403 for students](screenshots/83-d3-menu-student-refused.png)).

### Security groups

| Group | Inbound | Outbound |
| --- | --- | --- |
| `cafe-vpclink-sg` | none | 80 to the ALB group |
| `cafe-alb-sg` | 80 from the VPC Link group | 3000 to the task group |
| `cafe-task-sg` | 3000 from the ALB group | 443 (AWS APIs) |

Tasks have public IPs only to reach AWS; those addresses refused ports 3000, 80, 443 and 22 ([check](evidence/phase-d2a/20261129-001135Z-security-check-after-fixes.txt)).

### IAM, storage and audit

- 14 roles, one per component, no managed policies, no wildcard actions; `*` resources only where AWS requires it ([roles](TECHNICAL.md#iam-roles)).
- Buckets block public access, are encrypted and refuse plain HTTP; security headers on CloudFront; read-only containers ([review](SECURITY.md)).
- CloudTrail records management events in this region ([evidence](evidence/phase-c3/20261128-195828Z-six-alarms-dashboard-and-trail.txt)).
- Image scan findings were fixed with `apk upgrade` ([before and after](evidence/phase-d1/20261128-214620Z-ecr-scan-before-and-after.txt)).

### What we did not do

From [SECURITY.md](SECURITY.md) unless noted.

- No AWS WAF. No MFA, including staff.
- HTTP between VPC Link, ALB and tasks ([inventory](architecture/INVENTORY.md#what-is-not-used-checked-rather-than-assumed)).
- No custom domain: the default certificate allows TLS 1.0, and the API address works without CloudFront.
- The WebSocket token travels in the query string (logging is off).
- No VPC flow logs, no table point-in-time recovery, mutable image tags.
- SNS topic not encrypted; no customer KMS key.
- Uploaded file contents are not inspected.
- Services trust the gateway and do not verify the token signature again.
- No X-Ray tracing.
- Shared AWS account, deployed with another member's IAM user. The account ID and some names appear in the public repository.

## 8. Testing and results

| Test | Result | Proof |
| --- | --- | --- |
| Unit tests (menu 60, order 77, Lambdas 80) | **217 passed** | [log](evidence/phase-e-upload/20261129-151948Z-local-tests.txt) |
| Smoke test, latest deployment | **10 of 10** | [log](evidence/phase-e-upload/20261129-155727Z-post-pipeline-smoke.txt) |
| Browser test, latest deployment | **11 of 11** | [log](evidence/phase-e-upload/20261129-155727Z-post-pipeline-browser.txt) |
| WebSocket test after the rebuild | **19 of 19** | [log](evidence/phase-d2a/20261129-001135Z-rebuild-websocket.txt) |
| WebSocket test after photo upload | **17 of 19**; two browser pages were already connected | [log](evidence/phase-e-upload/20261129-151948Z-aws-websocket.txt) |
| Photo upload test | **27 of 27** (one earlier run stopped on a network error) | [log](evidence/phase-e-upload/20261129-155727Z-post-pipeline-upload-test.txt) |
| Menu management; 3 order limit; polling | **17/17, 12/12, 10/10** | [menu](evidence/phase-d3/20261129-084005Z-menu-management.txt), [limit](evidence/phase-d3/20261129-084005Z-open-order-limit.txt), [polling](evidence/phase-d3/20261129-084803Z-polling-fallback.txt) |
| Security check (before the rebuild and photo upload) | **91 pass, 13 findings, 0 fail** | [log](evidence/phase-d2a/20261129-001135Z-security-check-after-fixes.txt) |
| Security check after photo upload | **Incomplete:** one step did not return | [log](evidence/phase-e-upload/20261129-151948Z-security-check.txt) |

### Load test

From one laptop in Bhutan, through CloudFront ([method and discussion](LOADTEST.md)).

| | 100 users | 200 users | 500 users |
| --- | --- | --- | --- |
| Kind | realistic, 5 min | stress, 12 min | browsing only, 14 min |
| API throttle | normal 50/100 | raised | raised |
| Requests | 7,252 | 155,837 | 296,012 |
| p95 at API Gateway | 21 ms | 106 ms | 530 ms |
| p95 seen from Bhutan | 856 ms | 1,643 ms | 2,362 ms |
| Client errors | 0 | 2,561 (1.64%) | 235 (0.079%) |
| Most tasks, menu / order | 1 / 1 | 2 / 2 | **4** / 3 |
| Proof | [run](evidence/phase-d1/20261128-214620Z-load-realistic-100-users.txt) | [run](evidence/phase-d1/20261128-214620Z-load-stress-200-users.txt) | [run](evidence/phase-d1/20261128-214620Z-load-scale-500-browsing-users.txt) |

![Load test summary](screenshots/46-load-test-summary.png)

- The target (4 tasks and p95 under 500 ms at 100 users) was **not met as written**. 100 users reached only 19% CPU.
- Scaling out started after about 6 minutes ([chart](screenshots/47-load-scaling-over-time.png)).
- The test found 502 errors. After a keep-alive fix, a 300 user run had none ([before and after](evidence/phase-d2a/20261129-001135Z-load-502-before-and-after.txt)).
- The load tests ran before the rebuild and have not been repeated.

## 9. Monitoring and cost

### Dashboard and alarms

![Dashboard](screenshots/30-console-cloudwatch-dashboard.png)

| Alarm | Fires when |
| --- | --- |
| `cafe-api-5xx` | 5 or more server errors in 5 minutes |
| `cafe-api-latency-p95` | p95 over 500 ms for 3 minutes |
| `cafe-unhealthy-targets` | a task fails health checks for 2 minutes |
| `cafe-dlq-messages` | any message in the dead-letter queue |
| `cafe-lambda-errors` | an error in five of the functions (not sign-up) |
| `cafe-summary-missed` | no successful summary in 24 hours |

All six were OK on 2026-11-30 ([state](evidence/phase-f/20261130-031715Z-running-state.txt), [image](screenshots/31-console-cloudwatch-alarms.png)). The dead-letter and load-test alarms have fired ([dead letter](screenshots/53-cli-dead-letter-test.png), [load run](evidence/phase-d1/20261128-214620Z-load-scale-server-metrics.txt)). Logs are kept 7 days.

### Cost (estimates, not a bill)

| Situation | Per day |
| --- | --- |
| Normal day with night stop | about $1.30 |
| Deployed but idle | about $1.10 |
| Both services at 4 tasks all day | about $2.60 |
| After teardown | $0 |

Largest parts of a normal day: load balancer $0.56, Fargate $0.30, public IPv4 $0.15 ([COST.md](COST.md)). Spend up to the end of the load tests was estimated at $1.06 ([evidence](evidence/phase-d1/20261128-214620Z-cost-estimate-since-first-deployment.txt)). Left running 30 days: about $39.

**Budgets:** `cafe-warning` $30 and `cafe-cap` $60 with email alerts; they cover the whole shared account ([evidence](evidence/phase0/20261128-221400-budgets-deployed-with-alerts.txt)).

**Night schedule:** tasks go to 0 at 22:00 and back to 1 to 4 at 07:00 Thimphu time, so ordering is closed overnight ([night](evidence/phase-e-upload/20261129-162630Z-night-stop-observed.txt), [morning](evidence/phase-f/20261130-031715Z-morning-start-observed.txt)).

## 10. Challenges, limitations and future work

### Challenges

| Challenge | What we did | Proof |
| --- | --- | --- |
| More than 100 stack exports broke a lookup | Fixed the lookup | [PLAN log](PLAN.md) |
| The account allows only 10 Lambda runs at once | Capped the notifier at 3 | [TECHNICAL.md](TECHNICAL.md#event-path) |
| 502 errors under load | Longer keep-alive in the services | [evidence](evidence/phase-d2a/20261129-001135Z-load-502-before-and-after.txt) |
| Image scan findings | `apk upgrade` at build | [evidence](evidence/phase-d1/20261128-214620Z-ecr-scan-before-and-after.txt) |
| Teardown failed once on the edge stack | Built-in retry | [log](evidence/phase-d2a/20261129-001135Z-teardown.txt) |
| Early polling tests had script errors | Fixed and re-run; failed runs kept | [evidence index](evidence/EVIDENCE.md) |

### Limitations

| Limitation | Effect |
| --- | --- |
| 3 order limit is checked per task | With several tasks it could be passed |
| Menu is scanned and order history is unbounded | Slower and dearer as data grows |
| Slow scale out | A short rush is served by one task |
| Photo only when adding an item | To change it, delete and add again |
| A second device may not show a new order at once | It updates at the next status change or reload |
| Pipeline does not deploy Lambdas or templates | Two ways to deploy |
| Shared account | Others can change resources |

Full list: [TECHNICAL.md](TECHNICAL.md#known-limitations). Its note that the scheduled summary and 07:00 start were unchecked is now out of date (section 3).

### Future work

X-Ray instrumentation; a strict order limit using a transaction; menu caching and shorter history; faster scaling; MFA for staff, a custom domain and WAF; TLS inside the VPC; deploy Lambdas through the pipeline; our own AWS account with temporary credentials.

## 11. Team contributions

To be completed by the team. The README and proposal name three members; fill in or remove the fourth row.

| Member | Student number | Main work | Evidence (commits, documents) |
| --- | --- | --- | --- |
| _Member 1_ | | | |
| _Member 2_ | | | |
| _Member 3_ | | | |
| _Member 4_ | | | |

## 12. Appendix

### Screenshot index

Full list with what each proves: [screenshots/INDEX.md](screenshots/INDEX.md). All evidence: [evidence/EVIDENCE.md](evidence/EVIDENCE.md).

| Images | Content | Note |
| --- | --- | --- |
| 01 | Sign-in page | Current design, retaken 2026-11-30 |
| 02 to 11 | Live site | **Old page design**; the current design is in the `evidence/phase-e-upload/` images |
| 20 to 33 | AWS console | Image 25 predates the photo bucket origin |
| 40 to 48, 70 to 73 | Metrics and load charts | |
| 50 to 58 | Command line proof | |
| 60, 61 | First diagrams | Replaced by the diagrams in `architecture/` |
| 80 to 88 | Menu, order limit, polling tests | Old page design |

### Image credits

| Images | Source |
| --- | --- |
| Menu drawings | Original inline drawings in `frontend/js/illustrations.js` |
| Eight menu photos in `frontend/images/` | **Source and licence not recorded. The team must fill this in or replace them** |
| Suja and Ngaja photos | The same picture is used for both |
| Kewa Datshi | An earlier file was held back because it carried another party's watermark. A different file now on one laptop is not in git or on the site; the staff-added menu item shows an uploaded copy of that picture. **Source not recorded** |
| AWS service icons in the diagrams | As drawn by [Cloud Architecture Lab](https://github.com/norbutlepcha25/aws-resilience-simulator); AWS owns the icons |
| Screenshots | Taken by the project from its own system and AWS console |
