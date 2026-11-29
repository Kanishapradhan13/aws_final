# Requirements traceability

Built from the functional requirements and fixed rules in [CLAUDE.md](../CLAUDE.md), [ARCHITECTURE.md](ARCHITECTURE.md) and [PLAN.md](PLAN.md). Checked against the code and the files in `docs/evidence/` on 2026-11-29.

## Status words

| Status | Meaning |
| --- | --- |
| **Met** | Built, and an evidence file shows it working (on AWS, unless the row says local) |
| **Partial** | Part of it is built or proven. The row says what is not |
| **Changed** | Built differently from the plan. See [TECHNICAL.md](TECHNICAL.md#planned-vs-as-built) |
| **Configured** | Set in the templates, but the behaviour itself has not been observed |
| **Missing** | Not built |

## Summary

| Status | Count | Requirements |
| --- | --- | --- |
| Met | 45 | A2, A3, A4, S1, S2, S3, S4, S5, S6, S7, S8, S10, S11, T1, T2, T3, T4, T5, E1, E2, E3, E4, E5, E6, E7, D2, O1, O2, O4, O6, O8, O9, O10, P1, P2, P3, P4, P5, P6, P7, P9, P10, P11, G3, G5 |
| Partial | 8 | A1, S9, D1, D3, O3, G1, G2, G4 |
| Changed | 1 | O7 |
| Configured | 1 | P8 |
| Missing | 1 | O5 |
| Not due yet | 1 | G6 |

## Accounts and access

| ID | Requirement | Status | API route or component | AWS services | Test that proves it | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | Self sign-up only with a college email (`rub.edu.bt`) | **Partial.** Rejection verified on AWS. A successful self sign-up was never captured; the one college account existed (confirmed) until the teardown deleted it. The sign-up screens were only tested with Cognito faked in the browser | `signup` Lambda (PreSignUp), sign-up form | Cognito, Lambda | `signup.test.mjs`; direct invoke and real `SignUp` call; `npm run ui:check` | [c1: signup-non-college-rejected](evidence/phase-c1/20261128-184017Z-signup-non-college-rejected.txt), [d1: final-state](evidence/phase-d1/20261128-214620Z-final-state.txt), [a: a2-ui-mocked-cognito-and-websocket](evidence/phase-a/20261128-164838Z-a2-ui-mocked-cognito-and-websocket.txt) |
| A2 | Allowed domains are a parameter; accounts made by an administrator are let through | **Met** | `AllowedEmailDomains` parameter, `signup` Lambda | CloudFormation, Cognito, Lambda | `signup.test.mjs`; test users created by an administrator | [c1: user-pool-groups-immutable-email](evidence/phase-c1/20261128-184017Z-user-pool-groups-immutable-email.txt), [d2a: rebuild-approvals-and-users](evidence/phase-d2a/20261129-001135Z-rebuild-approvals-and-users.txt) |
| A3 | Every API call needs a signed-in user | **Met** | `ANY /api/{proxy+}` JWT authorizer | API Gateway, Cognito | Smoke test (401); security check (forged token) | [d2a: rebuild-smoke](evidence/phase-d2a/20261129-001135Z-rebuild-smoke.txt), [d2a: security-check-after-fixes](evidence/phase-d2a/20261129-001135Z-security-check-after-fixes.txt) |
| A4 | Only the `staff` group may change status, edit the menu or list all orders; students get 403 | **Met.** On AWS a student got 403 on adding, editing and deleting menu items, listing all orders and changing status, and the staff page said staff only | `requireStaff` in both services | Cognito groups, ECS | `auth.test.js`, `menu.test.js`; deployed smoke; live menu test | [c2: smoke-through-cloudfront](evidence/phase-c2/20261128-185901Z-smoke-through-cloudfront.txt), [d3: menu-management](evidence/phase-d3/20261129-084005Z-menu-management.txt), [screenshot](screenshots/83-d3-menu-student-refused.png) |

## Students

| ID | Requirement | Status | API route or component | AWS services | Test that proves it | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | View the menu | **Met** | `GET /api/menu` | ECS, DynamoDB | Smoke; browser check | [d2a: rebuild-browser](evidence/phase-d2a/20261129-001135Z-rebuild-browser.txt) |
| S2 | Place a pickup order and get a pickup code | **Met.** Any signed-in user can order, not only the `student` group | `POST /api/orders` | ECS, DynamoDB | Smoke; browser check | [c2: browser-order-through-cloudfront](evidence/phase-c2/20261128-185901Z-browser-order-through-cloudfront.txt), [d2a: rebuild-smoke](evidence/phase-d2a/20261129-001135Z-rebuild-smoke.txt) |
| S3 | Prices come from the menu table, never from the request | **Met** (unit and local tests of the deployed code) | `priceItems` in order-service | DynamoDB | `create-order.test.js`; local smoke sends a false price | [a: a2-local-smoke](evidence/phase-a/20261128-164838Z-a2-local-smoke.txt) |
| S4 | At most 3 open orders per student | **Met with one task running**, the normal state: the 4th order got 409 with a clear message, a Ready order still counted, a new order was accepted after one was Collected, and 10 simultaneous requests gave exactly 3 orders. **Still not strict by design** with several tasks or a lagging index; that case was not tested | order-service, `byStudent` index | DynamoDB | `create-order.test.js`; local smoke; live limit test | [d3: open-order-limit](evidence/phase-d3/20261129-084005Z-open-order-limit.txt), [refused](screenshots/85-d3-limit-fourth-order-refused.png), [accepted](screenshots/86-d3-limit-accepted-after-collected.png) |
| S5 | Pickup code `A-` plus 3 digits from an atomic daily counter | **Met, with one change:** after 999 orders in a day it grows to 4 digits | `COUNTER#<date>` row | DynamoDB | `units.test.js`; local smoke; smoke | [a: a2-local-smoke](evidence/phase-a/20261128-164838Z-a2-local-smoke.txt), [d2a: rebuild-smoke](evidence/phase-d2a/20261129-001135Z-rebuild-smoke.txt) |
| S6 | Creating an order is exactly one write to `cafe-orders` (no direct queue write) | **Met** | order-service; its role has no SQS permission | DynamoDB, IAM | `create-order.test.js` ("exactly one write") | [d2b: npm-test-and-lint](evidence/phase-d2b/20261129-073719Z-npm-test-and-lint.txt) |
| S7 | See own orders | **Met** | `GET /api/orders/mine` | ECS, DynamoDB | Unit tests; load test | [d1: load-realistic-100-users](evidence/phase-d1/20261128-214620Z-load-realistic-100-users.txt) |
| S8 | Green banner when the order is Ready, in under 2 seconds | **Met** (825 ms on the first deployment, 1,310 ms after the rebuild) | WebSocket, student page | API Gateway WebSocket, Pipes, SQS, Lambda | `check-ui-aws.js` | [c3: browser-ready-banner-over-websocket](evidence/phase-c3/20261128-195828Z-browser-ready-banner-over-websocket.txt), [d2a: rebuild-browser](evidence/phase-d2a/20261129-001135Z-rebuild-browser.txt) |
| S9 | A sound plays when the order is Ready | **Partial.** Verified in a local browser (two tones). Not checked on the deployed site or on a phone speaker. Browsers allow it only after a tap or key press | `alerts.js` | none | Local browser check | [a: ui-checkpoint-log](evidence/phase-a/20261128-164950Z-ui-checkpoint-log.txt) |
| S10 | If the socket drops, poll `GET /api/orders/mine` every 15 seconds | **Met.** With the socket closed and reconnections refused in the browser, requests were 15.3 to 15.8 s apart, Preparing and Ready arrived 7.3 s and 13.3 s after the staff request, and the page reconnected once allowed. A real network outage was not simulated | `live.js`, `config.json` | API Gateway, ECS | `npm run ui:check`; live fallback test | [d3: polling-fallback](evidence/phase-d3/20261129-084803Z-polling-fallback.txt), [status](screenshots/87-d3-polling-status-updated.png), [banner](screenshots/88-d3-polling-ready-banner.png) |
| S11 | No online payment and no SMS | **Met** by design: no payment or SMS component exists | none | none | Code and templates | [d2b: validate](evidence/phase-d2b/20261129-073719Z-validate.txt) |

## Canteen staff

| ID | Requirement | Status | API route or component | AWS services | Test that proves it | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | New orders appear live on a board | **Met** | `staff.html`, `order.created` | WebSocket API, Pipes, SQS, Lambda | `check-events-aws.js live`; browser check | [d2a: rebuild-websocket](evidence/phase-d2a/20261129-001135Z-rebuild-websocket.txt), [d2a: rebuild-browser](evidence/phase-d2a/20261129-001135Z-rebuild-browser.txt) |
| T2 | Status moves only Placed, Preparing, Ready, Collected, one step forward, enforced by a condition | **Met** (refusals shown in unit and local tests; forward steps on AWS) | `PATCH /api/orders/{orderId}/status` | DynamoDB conditional update | `status.test.js`; local smoke | [a: a2-local-smoke](evidence/phase-a/20261128-164838Z-a2-local-smoke.txt), [d2a: rebuild-smoke](evidence/phase-d2a/20261129-001135Z-rebuild-smoke.txt) |
| T3 | List today's orders | **Met** | `GET /api/orders`, `byDate` index | DynamoDB | `auth.test.js`; browser check | [d2a: rebuild-browser](evidence/phase-d2a/20261129-001135Z-rebuild-browser.txt) |
| T4 | Add, edit and delete menu items | **Met.** Added, repriced, marked unavailable (ordering it then gave 409) and deleted through CloudFront; the menu ended as it started | `POST`, `PUT`, `DELETE /api/menu` | CloudFront, API Gateway, ECS, DynamoDB | `menu.test.js`; local browser check; live menu test | [d3: menu-management](evidence/phase-d3/20261129-084005Z-menu-management.txt), [added](screenshots/80-d3-menu-item-added.png), [price](screenshots/81-d3-menu-price-edited.png), [sold out](screenshots/82-d3-menu-student-sees-sold-out.png), [deleted](screenshots/84-d3-menu-item-deleted.png) |
| T5 | Optional food photo | **Met.** Staff pick a photo when adding an item; the browser shrinks it to 640 pixels and sends it to a private bucket with a five minute signed form; students see it through CloudFront. Built with an `imageUrl` attribute (`photoKey` stays unused). A student is refused (403), and a wrong type or a file over 2 MB is refused by the service and by S3. A photo can only be set when the item is added through the page | `POST /api/menu/{itemId}/image-upload`, `PUT /api/menu/{itemId}`, `staff.html` | S3, CloudFront, API Gateway, ECS, IAM | `images.test.js`; `check-ui-mocked.js`; `check-upload-aws.js` (27 of 27) | [e: aws-upload-test](evidence/phase-e-upload/20261129-151948Z-aws-upload-test.txt), [preview](evidence/phase-e-upload/20261129-151948Z-aws-staff-photo-preview.png), [added](evidence/phase-e-upload/20261129-151948Z-aws-staff-item-added.png), [student view](evidence/phase-e-upload/20261129-151948Z-aws-student-sees-uploaded-photo.png), [bucket and IAM](evidence/phase-e-upload/20261129-150638Z-bucket-and-iam.txt) |

## Live update path

| ID | Requirement | Status | API route or component | AWS services | Test that proves it | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| E1 | One order write drives the event path: stream, Pipes (order changes only), FIFO queue grouped by order | **Met** | `cafe-orders-pipe`, `cafe-notify.fifo` | DynamoDB Streams, EventBridge Pipes, SQS | Deployment checks; queued message inspected | [c3: stacks-events-and-monitoring-deployed](evidence/phase-c3/20261128-195828Z-stacks-events-and-monitoring-deployed.txt), [c3: order-201-while-notifier-off](evidence/phase-c3/20261128-195828Z-order-201-while-notifier-off.txt) |
| E2 | Orders still work when notification is down | **Met** | event path | SQS | `check-events-aws.js broken` | [c3: order-201-while-notifier-off](evidence/phase-c3/20261128-195828Z-order-201-while-notifier-off.txt) |
| E3 | After 3 failed receives a message goes to the dead letter queue | **Met** | `cafe-notify-dlq.fifo` | SQS | `check-dlq-aws.sh` | [c3: poison-message-to-dlq-and-alarm](evidence/phase-c3/20261128-195828Z-poison-message-to-dlq-and-alarm.txt) |
| E4 | WebSocket connections are authorised by the Cognito token in the query string | **Met** | `$connect`, `ws-authorizer` | API Gateway, Lambda | `ws-authorizer.test.mjs`; four bad tokens refused on AWS | [d2a: rebuild-websocket](evidence/phase-d2a/20261129-001135Z-rebuild-websocket.txt) |
| E5 | Connections are saved with user, role and a 2 hour expiry, and deleted on disconnect | **Met** | `ws-connect`, `ws-disconnect` | Lambda, DynamoDB TTL | `ws-connections.test.mjs`; `check-events-aws.js live` | [d2a: rebuild-websocket](evidence/phase-d2a/20261129-001135Z-rebuild-websocket.txt) |
| E6 | `order.created` goes to staff; `order.status` goes to the owner and staff | **Met** | `notifier` | Lambda | `notifier.test.mjs`; `check-events-aws.js live` | [d2a: rebuild-websocket](evidence/phase-d2a/20261129-001135Z-rebuild-websocket.txt) |
| E7 | A connection that returns 410 Gone is deleted | **Met** | `notifier` | Lambda, DynamoDB | `check-events-aws.js stale` | [c3: stale-connection-deleted-after-410](evidence/phase-c3/20261128-195828Z-stale-connection-deleted-after-410.txt) |

## Daily summary

| ID | Requirement | Status | API route or component | AWS services | Test that proves it | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | Runs at 8 pm Asia/Thimphu | **Partial.** The schedule exists and is enabled with that time zone. Every run so far was started by hand; a scheduled firing has not been observed | `cafe-daily-summary` | EventBridge Scheduler | Schedule description | [c4: schedule-enabled-2000-thimphu](evidence/phase-c4/20261128-204418Z-schedule-enabled-2000-thimphu.txt) |
| D2 | Writes the day's totals to `cafe-summaries` | **Met** (totals compared with an independent query) | `summary` Lambda | Lambda, DynamoDB | `summary.test.mjs`; `deploy.sh layer4` | [c4: summary-run-1-row-and-publish](evidence/phase-c4/20261128-204418Z-summary-run-1-row-and-publish.txt), [c4: summary-run-2-safe-to-repeat](evidence/phase-c4/20261128-204418Z-summary-run-2-safe-to-repeat.txt) |
| D3 | Emails the admin through SNS (never students) | **Partial.** Published and counted as delivered by SNS. No person has confirmed that the email arrived | SNS topic `cafe-admin` | SNS | Topic metrics | [c4: summary-email-sns-metrics](evidence/phase-c4/20261128-204418Z-summary-email-sns-metrics.txt), [d2a: rebuild-summary-email](evidence/phase-d2a/20261129-001135Z-rebuild-summary-email.txt) |

## Delivery, operations and security

| ID | Requirement | Status | API route or component | AWS services | Test that proves it | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| O1 | A push to `main` lints, tests, builds ARM64 images tagged with the commit and deploys by ECS rolling update | **Met** for the services and frontend. Lambdas and templates are not deployed by the pipeline | `cafe-pipeline` | CodePipeline, CodeBuild, CodeConnections, ECR, ECS | Pipeline runs | [c5: pipeline-all-stages-succeeded](evidence/phase-c5/20261128-205450Z-pipeline-all-stages-succeeded.txt), [c5: codebuild-logs-build-and-frontend](evidence/phase-c5/20261128-205450Z-codebuild-logs-build-and-frontend.txt), [d2a: rebuild-pipeline](evidence/phase-d2a/20261129-001135Z-rebuild-pipeline.txt) |
| O2 | Six alarms: API errors, API latency, unhealthy tasks, dead letters, Lambda errors, missed summary | **Met** | `cafe-monitoring` | CloudWatch | Alarm list; dead letter alarm fired | [c3: six-alarms-dashboard-and-trail](evidence/phase-c3/20261128-195828Z-six-alarms-dashboard-and-trail.txt), [c3: poison-message-to-dlq-and-alarm](evidence/phase-c3/20261128-195828Z-poison-message-to-dlq-and-alarm.txt) |
| O3 | Alarm email arrives | **Partial.** The alarm action ran and SNS counted a delivery. Receipt not confirmed by a person | SNS | CloudWatch, SNS | Alarm history | [c3: poison-message-to-dlq-and-alarm](evidence/phase-c3/20261128-195828Z-poison-message-to-dlq-and-alarm.txt), [c4: summary-email-sns-metrics](evidence/phase-c4/20261128-204418Z-summary-email-sns-metrics.txt) |
| O4 | Logs kept 7 days and a dashboard | **Met** for the dashboard. Retention is set on every log group in the templates and was read back for one (`cafe-signup`) | `cafe-dashboard`, log groups | CloudWatch | Deployment checks | [c3: six-alarms-dashboard-and-trail](evidence/phase-c3/20261128-195828Z-six-alarms-dashboard-and-trail.txt), [c1: signup-non-college-rejected](evidence/phase-c1/20261128-184017Z-signup-non-college-rejected.txt) |
| O5 | X-Ray tracing through an ADOT sidecar | **Missing.** The sidecar is optional and off, and the services are not instrumented. It was first on the cut list | `EnableXRay` parameter | none in use | none | none |
| O6 | Audit trail | **Met** | `cafe-trail` | CloudTrail, S3 | Security check | [d2a: security-check-after-fixes](evidence/phase-d2a/20261129-001135Z-security-check-after-fixes.txt) |
| O7 | Encryption at rest with KMS default encryption | **Changed / Partial.** Tables use the AWS managed KMS key. S3 and ECR use AES-256 and the queues SQS managed keys, not KMS. The SNS topic is not encrypted, so that alarms can publish to it | data, events, edge | KMS, S3, SQS | Security check | [d2a: security-check-after-fixes](evidence/phase-d2a/20261129-001135Z-security-check-after-fixes.txt) |
| O8 | One IAM role per service, only the actions and resources used; `*` only where AWS requires | **Met** (`ecs:ListTasks` uses `*` limited by a condition) | 14 roles | IAM | Template checks; Access Analyzer | [d2a: security-check-after-fixes](evidence/phase-d2a/20261129-001135Z-security-check-after-fixes.txt), [d2b: validate](evidence/phase-d2b/20261129-073719Z-validate.txt) |
| O9 | Configuration in Parameter Store | **Met** for the services. The Lambdas get their values as environment variables from CloudFormation | `/cafe/...` | SSM Parameter Store, ECS | Deployment checks | [c2: ecs-steady-targets-healthy](evidence/phase-c2/20261128-185901Z-ecs-steady-targets-healthy.txt) |
| O10 | No secrets in the repository | **Met** at the time of the scan | git history | none | gitleaks | [d2a: security-check-after-fixes](evidence/phase-d2a/20261129-001135Z-security-check-after-fixes.txt) |

## Platform, cost and project rules

| ID | Requirement | Status | API route or component | AWS services | Test that proves it | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| P1 | Node.js 24, AWS SDK v3, plain HTML, CSS and JavaScript; Lambdas `nodejs24.x` with async handlers | **Met** | all code | ECS, Lambda | Code; function list | [c3: stacks-events-and-monitoring-deployed](evidence/phase-c3/20261128-195828Z-stacks-events-and-monitoring-deployed.txt), [d2b: npm-test-and-lint](evidence/phase-d2b/20261129-073719Z-npm-test-and-lint.txt) |
| P2 | ARM64 everywhere | **Met** | images, tasks, Lambdas, CodeBuild | ECS, Lambda, CodeBuild | Deployment checks | [c2: ecs-steady-targets-healthy](evidence/phase-c2/20261128-185901Z-ecs-steady-targets-healthy.txt), [c5: codebuild-logs-build-and-frontend](evidence/phase-c5/20261128-205450Z-codebuild-logs-build-and-frontend.txt) |
| P3 | us-east-1; names start `cafe-` and carry `Project=cafe` | **Met where AWS allows.** Some resource types take no tags or names, and AWS makes some ids (VPC, API, distribution) | all stacks | CloudFormation | Template checks; left over check | [d2b: validate](evidence/phase-d2b/20261129-073719Z-validate.txt), [d2a: nothing-left-after-teardown](evidence/phase-d2a/20261129-001135Z-nothing-left-after-teardown.txt) |
| P4 | Everything as code; no console changes except the GitHub connection approval | **Met.** A person also has to click the SNS confirmation email | 9 stacks plus budgets | CloudFormation, SAM | Delete and rebuild | [d2a: rebuild-deploy-all](evidence/phase-d2a/20261129-001135Z-rebuild-deploy-all.txt) |
| P5 | No NAT Gateway, EKS, RDS, EC2 or Secrets Manager; public subnets in two zones; tasks accept only the load balancer | **Met** | `cafe-network` | VPC | Network checks; security check | [c1: network-subnets-security-groups](evidence/phase-c1/20261128-184017Z-network-subnets-security-groups.txt), [d2a: security-check-after-fixes](evidence/phase-d2a/20261129-001135Z-security-check-after-fixes.txt) |
| P6 | Fargate 0.25 vCPU and 0.5 GB, 1 to 4 tasks on 50% CPU | **Met** | both services | ECS, Application Auto Scaling | Load test | [d1: load-scale-server-metrics](evidence/phase-d1/20261128-214620Z-load-scale-server-metrics.txt) |
| P7 | Tasks scheduled to 0 at 10 pm | **Met.** The 22:00 action was observed on 2026-11-29: both services went to 0 desired and 0 running by 22:00:51. The 07:00 start has not been observed | scheduled actions | Application Auto Scaling | Observed on AWS | [e: night-stop-observed](evidence/phase-e-upload/20261129-162630Z-night-stop-observed.txt) |
| P8 | ECR keeps the last 5 images; smallest CodeBuild size | **Configured** | lifecycle policy, build projects | ECR, CodeBuild | Template; build log shows the small size | [c5: codebuild-logs-build-and-frontend](evidence/phase-c5/20261128-205450Z-codebuild-logs-build-and-frontend.txt) |
| P9 | Cost alerts, cap $60 | **Met.** Budgets cover the whole shared account | `cafe-budgets` | AWS Budgets | Deployment check | [phase 0: budgets-deployed-with-alerts](evidence/phase0/20261128-221400-budgets-deployed-with-alerts.txt) |
| P10 | Unit tests for the business rules | **Met**: 187 tests | `services/`, `lambdas/` | none | `npm test` | [d2b: npm-test-and-lint](evidence/phase-d2b/20261129-073719Z-npm-test-and-lint.txt) |
| P11 | No AI attribution in commits | **Met** | commit-msg hook | none | Hook test | [phase 0: commit-msg-hook-strips-ai-attribution](evidence/phase0/20261128-221103-commit-msg-hook-strips-ai-attribution.txt) |

## Phase D and definition of done

| ID | Requirement | Status | API route or component | AWS services | Test that proves it | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| G1 | 100 concurrent users show ECS scaling from 1 to 4 tasks | **Partial.** 100 realistic users needed only 1 task. `menu-service` reached 4 under 500 browsing users with the throttle raised; `order-service` reached 3 | scaling policy | ECS | `loadtest.js` | [d1: load-realistic-100-users](evidence/phase-d1/20261128-214620Z-load-realistic-100-users.txt), [d1: load-scale-server-metrics](evidence/phase-d1/20261128-214620Z-load-scale-server-metrics.txt) |
| G2 | 95% of requests under 500 ms | **Partial.** With 100 users: 21 ms at API Gateway, but 856 ms measured from Bhutan | whole request path | API Gateway, CloudFront | `loadtest.js` | [d1: load-realistic-server-metrics](evidence/phase-d1/20261128-214620Z-load-realistic-server-metrics.txt), [d1: load-realistic-100-users](evidence/phase-d1/20261128-214620Z-load-realistic-100-users.txt), [d1: load-network-baseline](evidence/phase-d1/20261128-214620Z-load-network-baseline.txt) |
| G3 | `teardown.sh` then `deploy.sh` rebuilds everything from code, with the time recorded | **Met**: teardown 2,325 s, rebuild 1,354 s. Menu seed, test users, connection approval and email confirmation are separate steps | scripts | CloudFormation | Delete and rebuild | [d2a: teardown](evidence/phase-d2a/20261129-001135Z-teardown.txt), [d2a: rebuild-deploy-all](evidence/phase-d2a/20261129-001135Z-rebuild-deploy-all.txt) |
| G4 | Live demo from a fresh browser: sign up, order, Ready, banner | **Partial.** Sign in, order, Ready and banner are verified. Sign up from a fresh browser has not been run end to end on AWS | whole system | all | Browser check | [d2a: rebuild-browser](evidence/phase-d2a/20261129-001135Z-rebuild-browser.txt) |
| G5 | Evidence saved and documents written | **Met** with this phase. A few console views are only partly shown; the screenshot index lists them | `docs/` | none | none | [evidence index](evidence/EVIDENCE.md), [screenshot index](screenshots/INDEX.md) |
| G6 | Unused resources torn down after the presentation | **Not due yet** (Phase F). The teardown script has been proven | `teardown.sh` | all | Left over check | [d2a: nothing-left-after-teardown](evidence/phase-d2a/20261129-001135Z-nothing-left-after-teardown.txt) |

## Assumptions

1. **Sources.** `docs/` held no requirement source files (no proposal or course brief), so the requirements come from `CLAUDE.md`, `ARCHITECTURE.md` and `PLAN.md`. If the course brief asks for anything else, it is not traced here.
2. **Grouping and IDs** are ours, made for this table.
3. **Evidence across the rebuild.** The system was deleted and rebuilt on 2026-11-29 from the same code. Results from before the rebuild are used where the check was not repeated; the smoke, browser, WebSocket and pipeline checks were repeated afterwards. The security check and load tests ran before the rebuild.
4. **Local tests count** for rules inside the code (prices, order limit, status steps), because the same code is deployed. Rows say so.
5. **"Alarm email arrives" and "summary email"** stay partial until a person confirms receipt.
6. Where `CLAUDE.md` and an earlier plan differ, the current `CLAUDE.md` is the requirement.
