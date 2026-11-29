# Technical document (as built)

Campus Cafe Food Ordering System, DSO303 final project, as deployed on 2026-11-29 in `us-east-1`.

Related: [requirements](REQUIREMENTS.md) · [stacks and exports](ARCHITECTURE.md) · [cost](COST.md) · [load test](LOADTEST.md) · [security](SECURITY.md) · [demo script](DEMO.md) · [screenshots](screenshots/INDEX.md) · [evidence](evidence/EVIDENCE.md)

Contents: [Architecture](#architecture-and-data-flow) · [Data model](#data-model) · [API](#api-reference) · [Event path](#event-path) · [Security](#security-and-iam) · [Deployment](#deployment-and-configuration) · [Monitoring](#monitoring-and-alarms) · [Testing](#testing) · [Load test](#load-test-results) · [Cost](#cost) · [Limitations](#known-limitations) · [Planned vs as built](#planned-vs-as-built) · [Screenshots](#screenshots)

## Architecture and data flow

![As-built architecture](screenshots/61-architecture-as-built.png)

| Flow | Steps |
| --- | --- |
| Page load | Browser → CloudFront → private S3 bucket (read only through Origin Access Control). `config.json` tells the page the API path, the WebSocket URL and the Cognito ids |
| Sign in | Browser → Cognito user pool API → ID token (60 minutes) and refresh token (1 day), kept in `sessionStorage` |
| API request | Browser → CloudFront `/api/*` (not cached) → HTTP API (JWT check, throttle) → VPC Link → internal load balancer → `/api/menu*` to menu-service, everything else to order-service → DynamoDB |
| Photo upload | Staff page → `POST /api/menu/{itemId}/image-upload` → menu-service signs an S3 POST (5 minutes) → browser sends the resized JPEG straight to the private photo bucket → `PUT /api/menu/{itemId}` saves `imageUrl` |
| Photo view | Browser → CloudFront `/images/menu/*` → a CloudFront Function removes `/images` → photo bucket through Origin Access Control |
| Live update | order-service writes `cafe-orders` once → stream → EventBridge Pipe → `cafe-notify.fifo` → `notifier` Lambda → WebSocket API → browsers |
| Daily summary | EventBridge Scheduler (20:00 Asia/Thimphu) → `summary` Lambda → `cafe-summaries` row and SNS `cafe-admin` email |
| Delivery | Push to `main` → CodePipeline → CodeBuild (lint, tests, ARM64 images to ECR) → ECS rolling deploy → frontend upload and cache clear |

**Network.** One VPC `10.0.0.0/16` with public subnets `10.0.0.0/24` (us-east-1a) and `10.0.1.0/24` (us-east-1b), an Internet Gateway and no NAT Gateway. Fargate tasks have public IP addresses only so that they can reach AWS over HTTPS. Security groups form a chain: VPC Link → load balancer on 80 → tasks on 3000. Nothing else is allowed in.

**Compute.** Two ECS Fargate services in `cafe-cluster`, `cafe-menu-service` and `cafe-order-service`, each 0.25 vCPU, 0.5 GB, ARM64, desired 1, scaling 1 to 4 on 50% average CPU (scale out cooldown 60 s, scale in 120 s). Scheduled actions set the capacity to 0 at 22:00 and back to 1 to 4 at 07:00 Thimphu time. Containers run as a non-root user with a read only root filesystem and a writable `/tmp`. Deployments are rolling (minimum 100%, maximum 200%) with the circuit breaker and rollback on. Node keeps idle connections for 65 s, longer than the load balancer's 60 s.

## Data model

All tables use on-demand billing and the AWS managed KMS key.

| Table | Key | Attributes | Indexes and features |
| --- | --- | --- | --- |
| `cafe-menu` | `itemId` | `name`, `priceNu`, `available`, `imageUrl` (optional), `photoKey` (optional, unused) | none |
| `cafe-orders` | `orderId` | `studentId` (Cognito sub), `studentEmail`, `items` [`itemId`, `name`, `qty`, `priceNu`], `totalNu`, `status`, `pickupCode`, `orderDate` (YYYY-MM-DD, Thimphu), `createdAt` (ISO, UTC) | `byStudent` (`studentId`, `createdAt`), `byDate` (`orderDate`, `createdAt`), both projecting everything. Stream with new and old images |
| `cafe-connections` | `connectionId` | `userId`, `role` (`student` or `staff`), `expiresAt` (epoch seconds) | `byUser` (`userId`), `byRole` (`role`). TTL on `expiresAt`, 2 hours after connecting |
| `cafe-summaries` | `summaryId` | `DATE#<date>`: `date`, `totalOrders`, `collectedOrders`, `revenueNu`, `topItems`, `busiestHour`, `generatedAt`. `COUNTER#<date>`: `count` | none |

Order status moves one step at a time: `Placed` → `Preparing` → `Ready` → `Collected`. The update carries the condition `status = <previous status>`, so two staff pressing the same button cannot skip a step. "Open" means Placed, Preparing or Ready.

## API reference

Base URL: the CloudFront address, currently `https://d2gtolk77d9qq0.cloudfront.net` (it changes whenever `cafe-edge` is recreated). Send the Cognito **ID token** as `Authorization: Bearer <token>`.

| Method and path | Who | Success | Errors from the service |
| --- | --- | --- | --- |
| `GET /api/menu` | any signed-in user | 200 | 401 |
| `POST /api/menu` | staff | 201 | 400, 401, 403 |
| `PUT /api/menu/{itemId}` | staff | 200 | 400, 401, 403, 404 |
| `DELETE /api/menu/{itemId}` | staff | 204 | 401, 403, 404 |
| `POST /api/menu/{itemId}/image-upload` | staff | 200 | 400, 401, 403, 404, 413 |
| `POST /api/orders` | any signed-in user | 201 | 400, 401, 409 |
| `GET /api/orders/mine` | any signed-in user | 200 | 401 |
| `GET /api/orders` | staff | 200 | 401, 403 |
| `PATCH /api/orders/{orderId}/status` | staff | 200 | 400, 401, 403, 404, 409 |
| `GET /health` | load balancer only (not routed from the internet) | 200 | |

API Gateway has one route, `ANY /api/{proxy+}`; the services do the routing above. `POST /orders` is not limited to the `student` group: a staff member can order too.

Service errors look like `{"error":{"code":"conflict","message":"You already have 3 open orders"}}`. API Gateway answers a missing or bad token itself, with `401 {"message":"Unauthorized"}` (observed), and answers 429 when the throttle is exceeded.

The examples use the real shapes from the code and the test runs; ids and times are examples.

### Menu

```http
GET /api/menu
200
{"items":[{"itemId":"beef-momo","name":"Beef Momo (6 pieces)","priceNu":80,"available":true}]}
```

```http
POST /api/menu                      (staff)
{"name":"Butter Naan","priceNu":30}
201
{"item":{"itemId":"6f1c0d2e-1b7a-4f0e-9d0b-2a1f3c4d5e6f","available":true,"name":"Butter Naan","priceNu":30}}
```

`name` (1 to 80 characters) and `priceNu` (whole number, 1 to 10,000) are required on create **and** update; `available` and `photoKey` are optional. `PUT` also accepts `imageUrl`, but only `/images/menu/{itemId}.jpg` for that item. `PUT` returns `{"item":{...}}`; `DELETE` returns no body and deletes the item's photo (best effort).

### Menu photos

```http
POST /api/menu/suja/image-upload    (staff)
{"contentType":"image/jpeg","size":50000}
200
{"upload":{"url":"https://cafe-menu-images-<account>-us-east-1.s3.us-east-1.amazonaws.com/","fields":{"key":"menu/suja.jpg","Content-Type":"image/jpeg","Cache-Control":"no-cache","Policy":"...","X-Amz-Signature":"..."}},
 "imageUrl":"/images/menu/suja.jpg","expiresInSeconds":300,"maxBytes":2097152}
```

The browser posts every field and then the file to `url` as a multipart form. A signed **POST** is used instead of a signed PUT because its policy lets S3 itself enforce the size (1 byte to 2 MB), the content type, the key and the expiry. Accepted types are JPEG, PNG and WebP; the page always sends a JPEG at most 640 pixels wide, quality 0.8, from a source file of up to 10 MB. Each item has one fixed key, and objects carry `Cache-Control: no-cache`, so a replaced photo is picked up at once. The student menu shows `imageUrl`, else the photo bundled in `frontend/images/`, else the drawing.

### Orders

```http
POST /api/orders
{"items":[{"itemId":"ema-datshi-rice","qty":2}]}
201
{"orderId":"a78091e2-1daf-4cfe-bc1a-eb5da13fb94c","pickupCode":"A-001"}
```

Any price in the request is ignored. 1 to 20 lines, quantity 1 to 20 per item, repeated items merged. 400 for an unknown item, 409 for a sold-out item or a fourth open order.

```http
GET /api/orders/mine                (newest first, whole history)
200
{"orders":[{"orderId":"a78091e2-…","studentId":"…","studentEmail":"student@rub.edu.bt",
  "items":[{"itemId":"ema-datshi-rice","name":"Ema Datshi with Rice","qty":2,"priceNu":80}],
  "totalNu":160,"status":"Placed","pickupCode":"A-001",
  "orderDate":"2026-11-29","createdAt":"2026-11-29T07:21:51.135Z"}]}
```

`GET /api/orders` returns the same shape for today's orders (Thimphu date), oldest first.

```http
PATCH /api/orders/a78091e2-…/status   (staff)
{"status":"Preparing"}
200
{"order":{...,"status":"Preparing"}}
409
{"error":{"code":"conflict","message":"Only an order that is Preparing can be moved to Ready"}}
```

### WebSocket

Connect to `wss://<api-id>.execute-api.us-east-1.amazonaws.com/prod?token=<ID token>`. The URL is in `config.json`. A missing token is refused with 401, a bad one with 403. The browser only receives; it sends nothing.

```json
{"type":"order.created","order":{"orderId":"…","pickupCode":"A-003","status":"Placed","items":[{"itemId":"suja","qty":1,"name":"Suja (Butter Tea)","priceNu":20}],"totalNu":20,"studentId":"…","studentEmail":"…","orderDate":"2026-11-29","createdAt":"…"}}
{"type":"order.status","order":{"…":"…","status":"Ready"}}
```

The page keeps an order's furthest status, so a late or repeated message cannot move it backwards. When the socket is down the page polls (every 15 s by default) and reconnects with exponential backoff up to 30 s.

## Event path

| Step | Configuration |
| --- | --- |
| Stream | `cafe-orders`, new and old images |
| Pipe `cafe-orders-pipe` | Starts at LATEST, batch size 1, filter `eventName` INSERT or MODIFY. Message group = `orderId`, deduplication id = stream `eventID`. Failed records are retried until they leave the stream (24 hours) |
| Queue `cafe-notify.fifo` | Visibility timeout 180 s, SQS managed encryption, 3 receives then `cafe-notify-dlq.fifo` (kept 14 days) |
| Lambda `cafe-notifier` | Batch 10, maximum concurrency 3 (the account allows 10 Lambda runs at once), reports failed items only. Later messages of a failed order are failed too, to keep their order |
| Recipients | `order.created` to every staff connection. `order.status` to the owner (`byUser`) and staff (`byRole`). A modification that does not change the status is ignored |
| Gone connections | A 410 reply deletes the row; any other send error fails the message after the others were tried |

Measured: staff received `order.created` 1,677 ms and the student `Ready` 1,225 ms after the request was sent ([d2a: rebuild-websocket](evidence/phase-d2a/20261129-001135Z-rebuild-websocket.txt)); the banner appeared 1,310 ms after the staff click ([d2a: rebuild-browser](evidence/phase-d2a/20261129-001135Z-rebuild-browser.txt)). A message that could not be parsed reached the dead letter queue after three attempts 3 minutes apart (about 9.5 minutes), and the alarm fired about 2 minutes later ([c3: poison-message-to-dlq-and-alarm](evidence/phase-c3/20261128-195828Z-poison-message-to-dlq-and-alarm.txt)). With the notifier switched off, orders still returned 201 and the changes waited in the queue ([c3: order-201-while-notifier-off](evidence/phase-c3/20261128-195828Z-order-201-while-notifier-off.txt)).

## Security and IAM

| Control | As built |
| --- | --- |
| Authentication | Cognito `cafe-users` (Lite): email sign-in, immutable email, password of 8 or more with upper, lower and number, no account enumeration, client without a secret |
| Sign-up | PreSignUp Lambda accepts only exact allowed domains, in plain ASCII. Administrator-created users pass |
| Authorisation | API Gateway verifies the token; services read `sub` and `cognito:groups` without re-verifying. Safe only while the VPC Link is the sole way to the load balancer, which the security check verifies |
| WebSocket | Lambda authorizer verifies the ID token; no access or execution logging, because the token is in the URL |
| Throttling | HTTP API 50 requests a second, burst 100. WebSocket stage the same |
| Edge | HTTPS only; CloudFront adds HSTS, content security policy, `nosniff`, frame `DENY`, `no-referrer` |
| Storage | Buckets block public access, are encrypted, have ACLs off and refuse plain HTTP |
| Menu photos | Private bucket, read only by this CloudFront distribution; written only through a five minute signed form that staff can request; CORS allows POST from this site only |
| Audit | `cafe-trail`: management events, log file validation, logs kept 30 days |
| Secrets | None needed. Nothing secret in the repository or in environment variables |

### IAM roles

One role per component, trusted only by one AWS service, inline policies only.

| Role | May do |
| --- | --- |
| `cafe-ecs-execution-role` | Pull the two images, write the two log groups, read `/cafe/*` parameters. `ecr:GetAuthorizationToken` on `*` |
| `cafe-menu-task-role` | Scan, get, put, update, delete on `cafe-menu`; put and delete objects under `menu/` in the photo bucket |
| `cafe-order-task-role` | Get on menu; put and update on orders; query `byStudent` and `byDate`; update on summaries (counter) |
| `cafe-signup-role` | Its logs |
| `cafe-ws-authorizer-role` | Its logs |
| `cafe-ws-connect-role` / `cafe-ws-disconnect-role` | Logs; put / delete on connections |
| `cafe-notifier-role` | Receive and delete from the queue; query both connection indexes; delete a connection; post to connections on this API's `prod` stage |
| `cafe-summary-role` | Query `byDate`; put on summaries; publish to `cafe-admin` |
| `cafe-pipes-role` | Read the orders stream; send to the queue. `dynamodb:ListStreams` on `*` |
| `cafe-scheduler-role` | Invoke the summary function |
| `cafe-codebuild-role` | Logs, artifact objects, push to the two repositories. `ecr:GetAuthorizationToken` on `*` |
| frontend build role | Logs, artifacts, site bucket objects, cache invalidation |
| `cafe-codepipeline-role` | Artifacts, the connection, the two builds, deploy the two services and pass their roles. `ecs:DescribeTaskDefinition` and `ecs:ListTasks` (limited to the cluster) on `*` |

The security check ([d2a: security-check-after-fixes](evidence/phase-d2a/20261129-001135Z-security-check-after-fixes.txt)) gave **91 passed, 13 findings, 0 failed**. The findings and why each is accepted are in [SECURITY.md](SECURITY.md).

## Deployment and configuration

Nine stacks in five layers, plus `cafe-budgets`. Details and every export are in [ARCHITECTURE.md](ARCHITECTURE.md).

| Layer | Command | Stacks and actions |
| --- | --- | --- |
| 1 | `scripts/deploy.sh layer1` | network, data, auth |
| 2 | `scripts/deploy.sh layer2` | compute (repositories first), images, alb, compute, edge, frontend |
| 3 | `ADMIN_EMAIL=… scripts/deploy.sh layer3` | events, then edge and frontend again with the WebSocket URL |
| 4 | `scripts/deploy.sh layer4` | runs the summary once and checks the row |
| 5 | `scripts/deploy.sh layer5` | pipeline, monitoring |

### Parameters

| Stack | Parameter | Default | Set by |
| --- | --- | --- | --- |
| auth | `AllowedEmailDomains` | `rub.edu.bt` | `ALLOWED_EMAIL_DOMAINS` |
| compute | `DeployServices` | `true` | the script (`false` only for the first repository creation) |
| compute | `ImageTag` | `none` | the script: the commit id |
| compute | `DesiredCount` | 1 | `DESIRED_COUNT` |
| compute | `EnableXRay` / `AdotImage` | `false` / ADOT v0.51.0 | `ENABLE_XRAY` |
| edge | `ThrottleRateLimit` / `ThrottleBurstLimit` | 50 / 100 | `THROTTLE_RATE`, `THROTTLE_BURST` |
| edge | `WebSocketUrl` | empty | the script, after layer 3 |
| events | `AdminEmail` | required | `ADMIN_EMAIL` |
| events | `StaffGroup` | `staff` | |
| pipeline | `GitHubRepo` / `BranchName` | this repository / `main` | |

### Parameter Store

| Name | Created by | Read by |
| --- | --- | --- |
| `/cafe/tables/menu` | data | both services |
| `/cafe/tables/orders` | data | order-service |
| `/cafe/tables/summaries` | data | order-service |
| `/cafe/tables/connections` | data | nothing yet |
| `/cafe/websocket/endpoint` | events | nothing yet |

ECS injects the values when a task starts. The Lambdas receive theirs as environment variables from CloudFormation.

### Pipeline

`cafe-pipeline` (V2, superseded mode): **Source** (GitHub through CodeConnections) → **Build** (`cafe-build`, ARM small: `npm run lint`, `npm test`, build and push both images) → **Deploy** (both ECS services, then `cafe-frontend-deploy`). A push whose changes are all under `docs/` does not start it. Lambdas and templates are deployed with `scripts/deploy.sh`, not the pipeline. The connection must be approved once by a person.

### Delete and rebuild

`scripts/teardown.sh` took **2,325 s** (about 39 minutes) including one automatic retry of `cafe-edge`, and left nothing named `cafe-` except the budgets across 36 resource kinds ([d2a: teardown](evidence/phase-d2a/20261129-001135Z-teardown.txt), [d2a: nothing-left-after-teardown](evidence/phase-d2a/20261129-001135Z-nothing-left-after-teardown.txt)). `scripts/deploy.sh all` then rebuilt all nine stacks in **1,354 s** (22 minutes 34 seconds) with no failed events ([d2a: rebuild-deploy-all](evidence/phase-d2a/20261129-001135Z-rebuild-deploy-all.txt)). Afterwards: load the menu, create test users, approve the connection, confirm the email subscription. A teardown deletes all data and user accounts, and the CloudFront and API addresses change.

## Monitoring and alarms

All six alarms email `cafe-admin`.

| Alarm | Fires when | Missing data |
| --- | --- | --- |
| `cafe-api-5xx` | 5 or more HTTP API 5xx in 5 minutes | not breaching |
| `cafe-api-latency-p95` | API p95 latency over 500 ms for 3 minutes in a row | not breaching |
| `cafe-unhealthy-targets` | any unhealthy target for 2 minutes | not breaching |
| `cafe-dlq-messages` | 1 or more messages in the dead letter queue | not breaching |
| `cafe-lambda-errors` | any error from the authorizer, connect, disconnect, notifier or summary function in 5 minutes (`signup` is left out: a rejected sign-up counts as an error) | not breaching |
| `cafe-summary-missed` | no successful summary run in 24 hours (starts in alarm until the first run) | breaching |

Dashboard `cafe-dashboard`: alarm states, API requests and errors, API latency p50 and p95, ECS CPU, healthy tasks, queue depth and age, Lambda invocations and errors. Logs are JSON, one line per event, kept 7 days: `/ecs/cafe-menu`, `/ecs/cafe-order`, `/aws/lambda/cafe-*`, `/aws/codebuild/cafe-*`. Tokens and message bodies are not logged. There is no tracing.

## Testing

| Test | Where | Result | Evidence |
| --- | --- | --- | --- |
| Unit tests (menu 30, order 77, Lambdas 80) and lint, before photo upload | local | **187 passed** | [d2b: npm-test-and-lint](evidence/phase-d2b/20261129-073719Z-npm-test-and-lint.txt) |
| Deploy, teardown and smoke scripts against a fake AWS | local | **67 passed** | [d2b: script-tests](evidence/phase-d2b/20261129-073719Z-script-tests.txt) |
| Template checks (cfn-lint, SAM, project rules) | local and AWS validate | 10 templates, **0 failures** | [d2b: validate](evidence/phase-d2b/20261129-073719Z-validate.txt) |
| API checkpoint in docker compose | local | **38 passed** | [a: a2-local-smoke](evidence/phase-a/20261128-164838Z-a2-local-smoke.txt) |
| Browser checkpoint on the local stack | local | **26 passed** | [a: ui-checkpoint-log](evidence/phase-a/20261128-164950Z-ui-checkpoint-log.txt) |
| Photo upload version: unit tests (menu 60, order 77, Lambdas 80), local browser, faked browser, script tests | local | **217**, **29**, **35**, **69** passed | [e: local-tests](evidence/phase-e-upload/20261129-151948Z-local-tests.txt) |
| Cognito and WebSocket page behaviour, faked | local | **19 passed** | [a: a2-ui-mocked-cognito-and-websocket](evidence/phase-a/20261128-164838Z-a2-ui-mocked-cognito-and-websocket.txt) |
| Smoke test through CloudFront | AWS, after rebuild | **10 of 10** | [d2a: rebuild-smoke](evidence/phase-d2a/20261129-001135Z-rebuild-smoke.txt) |
| Browser test through CloudFront | AWS, after rebuild | **11 of 11** | [d2a: rebuild-browser](evidence/phase-d2a/20261129-001135Z-rebuild-browser.txt) |
| WebSocket test | AWS, after rebuild | **19 of 19** | [d2a: rebuild-websocket](evidence/phase-d2a/20261129-001135Z-rebuild-websocket.txt) |
| Stale connection | AWS, first deployment | **3 of 3** | [c3: stale-connection-deleted-after-410](evidence/phase-c3/20261128-195828Z-stale-connection-deleted-after-410.txt) |
| Notifier switched off | AWS, first deployment | **11 of 11** | [c3: order-201-while-notifier-off](evidence/phase-c3/20261128-195828Z-order-201-while-notifier-off.txt) |
| Dead letter queue and alarm | AWS, first deployment | reached the queue, alarm fired and cleared | [c3: poison-message-to-dlq-and-alarm](evidence/phase-c3/20261128-195828Z-poison-message-to-dlq-and-alarm.txt) |
| Menu add, edit, unavailable, delete; student 403 | AWS, after rebuild | **17 of 17** | [d3: menu-management](evidence/phase-d3/20261129-084005Z-menu-management.txt) |
| 3 open order limit, with a 10 request burst | AWS, after rebuild, 1 task | **12 of 12** | [d3: open-order-limit](evidence/phase-d3/20261129-084005Z-open-order-limit.txt) |
| Polling fallback with the WebSocket broken | AWS, after rebuild | **10 of 10**; polls 15.3 to 15.8 s apart | [d3: polling-fallback](evidence/phase-d3/20261129-084803Z-polling-fallback.txt) |
| Photo upload: staff upload, student view, refusals, delete | AWS, 2026-11-29 | **27 of 27** | [e: aws-upload-test](evidence/phase-e-upload/20261129-151948Z-aws-upload-test.txt) |
| Smoke and browser tests after the photo upload deployment | AWS | **10 of 10**, **11 of 11** | [e: aws-smoke](evidence/phase-e-upload/20261129-151948Z-aws-smoke.txt), [e: aws-browser](evidence/phase-e-upload/20261129-151948Z-aws-browser.txt) |
| WebSocket test after the same deployment | AWS | **17 of 19**: the 2 failures came from two browser pages already connected | [e: aws-websocket](evidence/phase-e-upload/20261129-151948Z-aws-websocket.txt) |
| Upload, smoke and browser tests on the pipeline's deployment | AWS | **27 of 27** (after one run stopped on a network error), **10 of 10**, **11 of 11** | [e: upload](evidence/phase-e-upload/20261129-155727Z-post-pipeline-upload-test.txt), [e: first run](evidence/phase-e-upload/20261129-155727Z-post-pipeline-upload-first-run.txt), [e: smoke](evidence/phase-e-upload/20261129-155727Z-post-pipeline-smoke.txt), [e: browser](evidence/phase-e-upload/20261129-155727Z-post-pipeline-browser.txt) |
| 22:00 night stop | AWS | observed: both services 0 of 0 | [e: night-stop-observed](evidence/phase-e-upload/20261129-162630Z-night-stop-observed.txt) |
| Security check | AWS, before rebuild | **91 pass, 13 findings, 0 fail** | [d2a: security-check-after-fixes](evidence/phase-d2a/20261129-001135Z-security-check-after-fixes.txt) |

## Load test results

Run from one laptop in Bhutan through CloudFront with `scripts/loadtest.js`. Full discussion in [LOADTEST.md](LOADTEST.md).

![Load test charts](screenshots/46-load-test-summary.png)

| | Realistic | Stress | Scaling |
| --- | --- | --- | --- |
| Virtual users / length | 100 / 5 min | 200 / 12 min | 500 browsing / 14 min |
| API throttle during the run | 50/100 (normal) | 1000/2000 | 1000/2000 |
| Requests | 7,252 | 155,837 | 296,012 |
| Client p50 / p95 ms | 313 / 856 | 717 / 1,643 | 1,089 / 2,362 |
| API Gateway p50 / p95 ms | 9 / 21 | 8 / 106 | 8 / 530 |
| Load balancer target p95 ms (menu / order) | 11 / 17 | 163 / 62 | 682 / 29 |
| Client errors | 0 | 2,561 (1.64%), of which 2,557 network | 235 (0.079%): 102 5xx, 133 network |
| Most tasks (menu / order) | 1 / 1 | 2 / 2 | 4 / 3 |

Evidence: [d1: load-realistic-100-users](evidence/phase-d1/20261128-214620Z-load-realistic-100-users.txt), [d1: load-realistic-server-metrics](evidence/phase-d1/20261128-214620Z-load-realistic-server-metrics.txt), [d1: load-stress-200-users](evidence/phase-d1/20261128-214620Z-load-stress-200-users.txt), [d1: load-stress-server-metrics](evidence/phase-d1/20261128-214620Z-load-stress-server-metrics.txt), [d1: load-scale-500-browsing-users](evidence/phase-d1/20261128-214620Z-load-scale-500-browsing-users.txt), [d1: load-scale-server-metrics](evidence/phase-d1/20261128-214620Z-load-scale-server-metrics.txt).

- **Scaling run, split:** before menu had 4 healthy tasks, API p95 was 615 ms with 91 5xx; with 4 tasks it was 12 ms with 2 5xx.
- **The target** (100 users, scale 1 to 4, p95 under 500 ms) is only partly met: see [G1 and G2](REQUIREMENTS.md#phase-d-and-definition-of-done).
- **502 fix:** after raising the keep alive timeout, a 3 minute run with 300 users made 53,852 requests with 0 errors (client p50 658 ms, p95 1,473 ms) and the load balancer returned 0 502s, against 39 to 50 in comparable stretches before ([d2a: load-502-300-users](evidence/phase-d2a/20261129-001135Z-load-502-300-users.txt), [d2a: load-502-before-and-after](evidence/phase-d2a/20261129-001135Z-load-502-before-and-after.txt)). The runs differ in user count, and menu CPU peaked at 98% in both.

## Cost

Estimates from us-east-1 list prices; details in [COST.md](COST.md).

| Situation | Per day |
| --- | --- |
| Normal day, night stop on, about 2 pushes | about $1.30 |
| Deployed but idle | about $1.10 |
| Both services held at 4 tasks, 07:00 to 22:00 | about $2.60 |
| After teardown | $0 |

Largest items on a normal day: load balancer $0.56, Fargate $0.30, public IPv4 $0.15. Estimated spend from the first deployment to the end of the load tests was **$1.06** ([d1: cost-estimate-since-first-deployment](evidence/phase-d1/20261128-214620Z-cost-estimate-since-first-deployment.txt)). The budgets (`cafe-warning` $30, `cafe-cap` $60) measure the whole shared account, so their figure includes other projects.

## Known limitations

| Limitation | Effect | Possible fix |
| --- | --- | --- |
| 3 open order limit checked per task against an eventually consistent index (held on AWS with one task, including 10 simultaneous requests) | With several tasks, or if the index lags, simultaneous requests can exceed 3 | A per-student counter updated in a transaction with the order |
| `GET /menu` scans on every request | CPU and read cost under load | Cache for a few seconds |
| `GET /orders/mine` returns all history | Slower over time | Limit to recent orders |
| Scale out takes about 6 minutes to start | A short rush is served by one task | Step scaling or a lower target |
| No X-Ray | Planned feature absent | Instrument the services |
| A photo can be chosen only when an item is added | To change or retry a photo, delete the item and add it again | A "change photo" button on each item |
| Uploaded bytes are not inspected | A staff member could store a non-image labelled as an image | Check the file in a function triggered by the upload |
| A live student page shows an order placed on another device only after its status next changes or the page reloads | A second device looks out of date for a while | Send `order.created` to the owner too, or refresh on focus |
| Sign-up never run end to end on the deployed site | Demo risk | Rehearse with a college address |
| Scheduled summary and 07:00 start not yet checked (the 22:00 stop was observed) | Configured only | Check after 20:00 and 07:00 |
| HTTP API reachable without CloudFront; TLS 1.0 allowed on the default certificate; no WAF, MFA, flow logs or table backups | Accepted risks | See [SECURITY.md](SECURITY.md) |
| Pipeline does not deploy Lambdas or templates; pipeline deploys show as drift on the compute stack | Two ways to deploy | Add a deploy stage |
| Shared AWS account and a team member's IAM user for deployment | Others can change resources | Own account and temporary credentials |

## Planned vs as built

The plan is the project rules file `CLAUDE.md` and the first version of [PLAN.md](PLAN.md).

![Original plan](screenshots/60-architecture-original-plan.png)

| Topic | Planned | As built | Why |
| --- | --- | --- | --- |
| College domain | Ask; default `cst.edu.bt` | `rub.edu.bt`, a comma separated parameter | The team's real college domain |
| Stacks | 9 stacks | 9 stacks plus `cafe-budgets` | Cost alerts had to exist before anything else and survive teardown |
| Stack order | alb, compute, events, edge | edge in layer 2, events in layer 3; the WebSocket URL is passed to edge afterwards | The site and API had to work before the event path existed |
| Frontend WebSocket address | not specified | Generated `config.json`; the content security policy names the exact address | The address is only known after layer 3 |
| X-Ray | ADOT sidecar, first to cut | Optional sidecar, off; no instrumentation | Cut for time |
| Food photo | optional `photoKey` | `imageUrl`, a private bucket served at `/images/menu/*`, signed POST upload | Added after the first release; a signed POST enforces the size limit in S3 |
| Encryption | KMS default encryption | KMS AWS managed key on tables; S3 and ECR AES-256; SQS managed keys; SNS unencrypted | CloudWatch alarms cannot publish to a topic using `alias/aws/sns`; a customer key costs money |
| Parameter Store | Config in Parameter Store or CloudFormation parameters | 5 parameters; services read them, Lambdas use environment variables | Lambdas are deployed by the same stacks that know the values |
| CloudTrail | listed | One single-region trail with its own bucket, added in Phase B | Complete the audit story cheaply |
| Night stop | Scheduled to 0 at 10 pm | Minimum and maximum 0 at 22:00, 1 to 4 at 07:00 | So load cannot restart tasks at night |
| Pickup code | `A-` and 3 digits | 4 digits after 999 | Codes must stay unique |
| Who may order | `POST /orders` for students | Any signed-in user, staff included | The service checks only that the caller is signed in |
| 3 open orders | A student may have at most 3 | Per-task queue; not strict across tasks | One write per order rules out a separate counter transaction |
| Notifier scaling | not specified | Maximum concurrency 3 | The account's Lambda concurrency limit is 10 |
| Pipeline trigger | Push to `main` | Push to `main` except `docs/**` | Documentation pushes should not redeploy |
| Pipeline stages | build, push, ECS deploy | Adds a frontend deploy action | The site is part of the app |
| Repo scripts | `capture-evidence.sh` | `capture-ui-evidence.js` and several check scripts | Different checks needed different tools |
| Load balancer timeouts | not specified | Node keep alive 65 s, load balancer idle 60 s | Fixed 502s found by the load test |
| Hardening | not specified | Security headers, HTTPS-only bucket policies, read only containers | Findings of the security check |
| Image patching | `node:24` base | Plus `apk upgrade` at build | Image scan findings |
| Load target | 100 users scale 1 to 4, p95 under 500 ms | Partly met | 100 users do not generate enough CPU; distance adds latency |

## Screenshots

Every image and what it proves is listed in [screenshots/INDEX.md](screenshots/INDEX.md).

<!-- screenshots:start -->

### A. Live site (Playwright, 1440x900; email addresses covered)

| No. | File | What it proves |
| --- | --- | --- |
| 01 | [01-site-sign-in.png](screenshots/01-site-sign-in.png) | The deployed site asks for a college email and password |
| 02 | [02-site-student-menu.png](screenshots/02-site-student-menu.png) | A signed-in student sees the menu with prices from the table |
| 03 | [03-site-student-cart.png](screenshots/03-site-student-cart.png) | Items and total in the cart before ordering |
| 04 | [04-site-order-confirmation-pickup-code.png](screenshots/04-site-order-confirmation-pickup-code.png) | An order returns a pickup code |
| 05 | [05-site-student-status-before-ready.png](screenshots/05-site-student-status-before-ready.png) | The student sees the status change while the order is being prepared |
| 06 | [06-site-staff-board-new-order.png](screenshots/06-site-staff-board-new-order.png) | The new order appears on the live staff board |
| 07 | [07-site-staff-status-preparing.png](screenshots/07-site-staff-status-preparing.png) | Staff move the order to Preparing |
| 08 | [08-site-staff-board-ready.png](screenshots/08-site-staff-board-ready.png) | Staff mark the order Ready |
| 09 | [09-site-student-ready-banner.png](screenshots/09-site-student-ready-banner.png) | The green Ready banner on the student page |
| 10 | [10-site-student-mobile.png](screenshots/10-site-student-mobile.png) | The student page on a phone-sized screen |
| 11 | [11-site-staff-board-empty.png](screenshots/11-site-staff-board-empty.png) | The board is empty after the order is collected |

### B. AWS console (read only, redacted)

| No. | File | What it proves |
| --- | --- | --- |
| 20 | [20-console-cloudformation-stacks.png](screenshots/20-console-cloudformation-stacks.png) | The cafe stacks and their status |
| 21 | [21-console-codepipeline.png](screenshots/21-console-codepipeline.png) | All pipeline stages succeeded |
| 22 | [22-console-ecs-cluster-services.png](screenshots/22-console-ecs-cluster-services.png) | Both ECS services, 1 of 1 tasks running |
| 22b | [22b-console-ecs-tasks.png](screenshots/22b-console-ecs-tasks.png) | Running ARM64 tasks, healthy |
| 23 | [23-console-ecs-auto-scaling.png](screenshots/23-console-ecs-auto-scaling.png) | Auto scaling 1 to 4 tasks, with the scale out and in from the load test |
| 24 | [24-console-alb-target-groups.png](screenshots/24-console-alb-target-groups.png) | The menu target group: 1 of 1 healthy |
| 24b | [24b-console-alb-order-target-group.png](screenshots/24b-console-alb-order-target-group.png) | The order target group: 1 of 1 healthy |
| 25 | [25-console-cloudfront-distribution.png](screenshots/25-console-cloudfront-distribution.png) | The distribution and its two origins |
| 26 | [26-console-dynamodb-tables.png](screenshots/26-console-dynamodb-tables.png) | The four tables |
| 27 | [27-console-dynamodb-orders-stream.png](screenshots/27-console-dynamodb-orders-stream.png) | The stream on cafe-orders |
| 28 | [28-console-eventbridge-pipe.png](screenshots/28-console-eventbridge-pipe.png) | The running pipe from the stream to the queue |
| 29 | [29-console-sqs-queues.png](screenshots/29-console-sqs-queues.png) | The FIFO queue and its dead letter queue |
| 30 | [30-console-cloudwatch-dashboard.png](screenshots/30-console-cloudwatch-dashboard.png) | The dashboard |
| 31 | [31-console-cloudwatch-alarms.png](screenshots/31-console-cloudwatch-alarms.png) | The six cafe alarms are OK; the TargetTracking alarms belong to auto scaling |
| 32 | [32-console-api-gateway-routes.png](screenshots/32-console-api-gateway-routes.png) | The one API route, with an authorizer and the load balancer integration attached |
| 33 | [33-console-api-gateway-stages.png](screenshots/33-console-api-gateway-stages.png) | The HTTP API stage (throttling values are in image 57) |

### C. CloudWatch images (get-metric-widget-image), current deployment

| No. | File | What it proves |
| --- | --- | --- |
| 40 | [40-dashboard-api-requests-errors.png](screenshots/40-dashboard-api-requests-errors.png) | API requests, 4xx and 5xx |
| 41 | [41-dashboard-api-latency.png](screenshots/41-dashboard-api-latency.png) | API latency p50 and p95 against the 500 ms line |
| 42 | [42-dashboard-ecs-cpu.png](screenshots/42-dashboard-ecs-cpu.png) | CPU of both services |
| 43 | [43-dashboard-healthy-tasks.png](screenshots/43-dashboard-healthy-tasks.png) | Healthy tasks |
| 44 | [44-dashboard-notification-queue.png](screenshots/44-dashboard-notification-queue.png) | Queue and dead letter queue stay empty |
| 45 | [45-dashboard-lambda.png](screenshots/45-dashboard-lambda.png) | Notifier and summary invocations and errors |

### D. Load test charts, from the saved results

| No. | File | What it proves |
| --- | --- | --- |
| 46 | [46-load-test-summary.png](screenshots/46-load-test-summary.png) | p95 latency (client and server), requests and errors for the three runs |
| 47 | [47-load-scaling-over-time.png](screenshots/47-load-scaling-over-time.png) | Requests, latency and tasks over the scaling run: menu 1 to 4, order to 3 |
| 48 | [48-load-502-before-after.png](screenshots/48-load-502-before-after.png) | No 502 responses after the keep-alive fix |

### E. CloudWatch images of the scaling run (the deployment before the rebuild)

| No. | File | What it proves |
| --- | --- | --- |
| 70 | [70-load-run-api-latency.png](screenshots/70-load-run-api-latency.png) | API p95 above 500 ms until the services scaled out |
| 71 | [71-load-run-requests-errors.png](screenshots/71-load-run-requests-errors.png) | Requests and 5xx per minute |
| 72 | [72-load-run-ecs-cpu.png](screenshots/72-load-run-ecs-cpu.png) | CPU against the 50% scaling target |
| 73 | [73-load-run-healthy-tasks.png](screenshots/73-load-run-healthy-tasks.png) | Healthy tasks rise to 4 and 3, then scale in |

### H. Live tests of the menu, the order limit and the polling fallback

| No. | File | What it proves |
| --- | --- | --- |
| 80 | [80-d3-menu-item-added.png](screenshots/80-d3-menu-item-added.png) | Staff added a menu item |
| 81 | [81-d3-menu-price-edited.png](screenshots/81-d3-menu-price-edited.png) | Staff changed its price from Nu 33 to Nu 44 |
| 82 | [82-d3-menu-student-sees-sold-out.png](screenshots/82-d3-menu-student-sees-sold-out.png) | The student sees it as sold out and cannot add it |
| 83 | [83-d3-menu-student-refused.png](screenshots/83-d3-menu-student-refused.png) | The staff page refuses a student |
| 84 | [84-d3-menu-item-deleted.png](screenshots/84-d3-menu-item-deleted.png) | The item is deleted and the menu is as before |
| 85 | [85-d3-limit-fourth-order-refused.png](screenshots/85-d3-limit-fourth-order-refused.png) | The fourth open order is refused with a clear message |
| 86 | [86-d3-limit-accepted-after-collected.png](screenshots/86-d3-limit-accepted-after-collected.png) | A new order is accepted after one is Collected |
| 87 | [87-d3-polling-status-updated.png](screenshots/87-d3-polling-status-updated.png) | Preparing arrived by polling with the WebSocket broken (the indicator is above the visible area) |
| 88 | [88-d3-polling-ready-banner.png](screenshots/88-d3-polling-ready-banner.png) | The Ready banner arrived by polling; the page says it is checking for updates |

### F. Command line proof

| No. | File | What it proves |
| --- | --- | --- |
| 50 | [50-cli-stack-statuses.png](screenshots/50-cli-stack-statuses.png) | All cafe stacks complete |
| 51 | [51-cli-healthy-targets.png](screenshots/51-cli-healthy-targets.png) | Healthy targets in two Availability Zones, services 1 of 1 |
| 52 | [52-cli-websocket-timing.png](screenshots/52-cli-websocket-timing.png) | Bad tokens refused; pushes arrive in 718 to 1,677 ms |
| 53 | [53-cli-dead-letter-test.png](screenshots/53-cli-dead-letter-test.png) | A poisoned message reaches the dead letter queue after 3 tries and raises the alarm |
| 54 | [54-cli-summary-result.png](screenshots/54-cli-summary-result.png) | The daily summary matches an independent query |
| 55 | [55-cli-pipeline-stages.png](screenshots/55-cli-pipeline-stages.png) | The latest pipeline run succeeded in every stage |
| 56 | [56-cli-alarms.png](screenshots/56-cli-alarms.png) | State of the six alarms |
| 57 | [57-cli-api-routes-and-stages.png](screenshots/57-cli-api-routes-and-stages.png) | API routes, authorisation and throttling |
| 58 | [58-cli-delete-and-rebuild.png](screenshots/58-cli-delete-and-rebuild.png) | Rebuild from code in 1,354 s with no failed events |

### G. Architecture diagrams (PNG and SVG)

| No. | File | What it proves |
| --- | --- | --- |
| 60 | [60-architecture-original-plan.png](screenshots/60-architecture-original-plan.png) ([SVG](screenshots/60-architecture-original-plan.svg)) | The original plan |
| 61 | [61-architecture-as-built.png](screenshots/61-architecture-as-built.png) ([SVG](screenshots/61-architecture-as-built.svg)) | As built, with differences numbered and highlighted |

<!-- screenshots:end -->
