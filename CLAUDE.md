# Cafe Food Ordering System on AWS (DSO303 final project)

Group project for DSO303 (AWS cloud architecture), College of Science and Technology, Royal University of Bhutan. Worth 35% of the module. We are building a working, deployed cloud-native app and must also prove it with evidence and documentation.

Read this whole file before doing anything. Follow it in every session.

## What we are building

Students sign in with a college email, view a menu, and place an order for pickup. Canteen staff see new orders live on a board and move each order through Placed, Preparing, Ready, Collected. The student's screen shows a green banner and plays a sound the moment the order is Ready. At 8 pm Asia/Thimphu the admin gets an emailed daily sales summary. No online payment (pay at pickup) and no SMS.

## Fixed decisions (do not change without asking the human)

- Region: us-east-1. Language: Node.js 24 for services and Lambdas, AWS SDK v3. Frontend: plain HTML, CSS and JavaScript, no build step.
- Lambdas use the `nodejs24.x` runtime on arm64, with async/await handlers only (no callback handlers). Docker images for services use a `node:24` base image.
- Every AWS resource name starts with `cafe-` and carries the tag `Project=cafe`.
- Everything is defined as code with CloudFormation and SAM. Never create or change a resource by hand in the console, except the GitHub connection approval in Phase C.
- Notify students in-app over WebSocket, never by SNS email. SNS is only for the admin summary and CloudWatch alarm emails.
- No NAT Gateway, no EKS, no RDS, no EC2, no Secrets Manager. Fargate tasks run in public subnets with public IPs. Their security group only allows inbound traffic from the ALB security group.
- Use two public subnets in two Availability Zones, because an ALB requires it.
- Architecture is ARM64 everywhere because we build on Apple Silicon. Fargate runtimePlatform ARM64, Lambdas arm64, CodeBuild ARM_CONTAINER image. Never build amd64 images.

## Architecture

Request path: Student or staff browser, CloudFront (default behaviour to private S3 through Origin Access Control, `/api/*` to the HTTP API with the Authorization header forwarded), API Gateway HTTP API with a Cognito JWT authorizer and throttling, VPC Link, internal ALB, then ECS Fargate. The ALB sends `/api/menu*` to menu-service and everything else to order-service. Both are 0.25 vCPU and 0.5 GB.

Event path (one DynamoDB write drives everything): order-service writes to `cafe-orders`. DynamoDB Streams (new and old images) feed EventBridge Pipes, which filter to order changes and send to the SQS FIFO queue `cafe-notify.fifo` with MessageGroupId set to the orderId. After 3 failed receives a message goes to the DLQ. The Notifier Lambda reads the queue, looks up connections in `cafe-connections`, and calls PostToConnection on the WebSocket API. It deletes any connection that returns 410 Gone.

Daily summary: EventBridge Scheduler (8:00 pm, time zone Asia/Thimphu) invokes the summary Lambda. It queries `cafe-orders` by the `byDate` index, writes `cafe-summaries`, and publishes to the SNS topic `cafe-admin`.

Delivery: GitHub push to main, CodePipeline (through CodeConnections), CodeBuild (lint, tests, Docker build, push to ECR tagged with the commit ID), then an ECS rolling deploy. CloudWatch has logs, a dashboard and 6 alarms (API errors, API latency, unhealthy tasks, DLQ messages, Lambda errors, missed daily summary). X-Ray runs through an ADOT sidecar and is the first thing to cut if time is short. CloudTrail, KMS default encryption, IAM and SSM Parameter Store complete the security and config story.

The nine CloudFormation stacks are: network, data, auth, alb, compute, events, edge, pipeline, monitoring. Separately, `cafe-budgets` (`infra/budgets.yaml`) holds the cost alerts. It is the only stack deployed in Phase 0.

## Data model (defaults, adjust only if needed and tell the human)

- `cafe-menu`: partition key `itemId`. Attributes `name`, `priceNu`, `available`, `photoKey` (optional).
- `cafe-orders`: partition key `orderId`. Attributes `studentId` (Cognito sub), `studentEmail`, `items` (list of itemId, name, qty, priceNu), `totalNu`, `status`, `pickupCode`, `orderDate` (YYYY-MM-DD in Asia/Thimphu), `createdAt`. Indexes `byStudent` (studentId, createdAt) and `byDate` (orderDate, createdAt). Streams on, new and old images.
- `cafe-connections`: partition key `connectionId`. Attributes `userId`, `role`, `expiresAt` (TTL, 2 hours). Indexes `byUser` (userId) and `byRole` (role).
- `cafe-summaries`: partition key `summaryId`. `DATE#<yyyy-mm-dd>` rows hold daily totals. `COUNTER#<yyyy-mm-dd>` rows hold the atomic pickup counter.
- All tables on-demand billing with default encryption.

## Business rules

- Prices always come from `cafe-menu`, never from the request body.
- A student may have at most 3 open orders. Open means Placed, Preparing or Ready.
- Pickup code is `A-` plus a 3 digit number from an atomic ADD counter for that day, for example A-047.
- Creating an order is exactly one DynamoDB write to `cafe-orders`. Do not also write to SQS from the service.
- Status moves only Placed, Preparing, Ready, Collected, one step forward, enforced with a DynamoDB condition expression.
- Only users in the Cognito `staff` group may change status, edit the menu or list all orders. API Gateway validates the JWT. The services decode the already-validated token and read `sub` and `cognito:groups`. Return 403 for students on staff routes.
- Self sign-up only for college email addresses. The pre-signup Lambda rejects other domains. Ask the human for the exact domain (default `cst.edu.bt`) and keep it in a parameter. Let admin-created users through.
- WebSocket: the browser connects with the Cognito token in the query string. A Lambda authorizer validates it. The connect Lambda saves connectionId, userId, role and expiresAt. The disconnect Lambda deletes the row. If the socket drops, the page falls back to polling `GET /api/orders/mine` every 15 seconds.
- Message types pushed to browsers: `order.created` (to all staff) and `order.status` (to the student who owns the order, and to staff).

## API routes (all under /api)

- `GET /menu` (any signed-in user)
- `POST /menu`, `PUT /menu/{itemId}`, `DELETE /menu/{itemId}` (staff)
- `POST /orders` (student)
- `GET /orders/mine` (student)
- `GET /orders` (staff, today's orders)
- `PATCH /orders/{orderId}/status` (staff)
- Every service also exposes `GET /health` for the ALB.

## IAM

One role per service: ws-connect, menu-task, order-task, notifier, summary, plus roles for Pipes, Scheduler, CodeBuild and CodePipeline. Give each only the specific actions and resource ARNs it uses. Never use `*` for actions or for resources unless the AWS API truly requires it, and say so in a comment when that happens.

## Cost and safety rules

The class gave us $200 of credits. Our hard cap is $60. Expected running cost is about $3 to $5 a day.

- Smallest sizes only. Fargate 0.25 vCPU and 0.5 GB, desired count 1, auto scaling 1 to 4 on 50% CPU, scheduled to 0 at 10 pm.
- CloudWatch log retention 7 days. ECR lifecycle keeps the last 5 images. CodeBuild on the smallest instance.
- Anything that could cost more than a few dollars a day needs the human's approval first.
- The account is shared. Only touch resources named `cafe-*` or tagged `Project=cafe`. Never modify or delete anything else.
- Never commit secrets, keys or tokens. Config goes in SSM Parameter Store or CloudFormation parameters.
- Before ending a session, say what is currently running and what it costs per day. Offer to scale Fargate to 0 and delete the `alb` stack.
- Deletion is allowed only for `cafe-` resources and only through CloudFormation, or through `scripts/teardown.sh`.

## Repo layout

`services/menu`, `services/order`, `lambdas/`, `frontend/`, `infra/` (one template per stack), `scripts/` (`deploy.sh`, `teardown.sh`, `smoke.sh`, `capture-evidence.sh`), `docs/`, `docs/evidence/`.

## How we work

We work in phases. The human tells you which phase to run. Do only that phase.

- Phase A: develop the application and test it locally with unit tests and docker compose against DynamoDB Local. No AWS spend.
- Phase B: write all CloudFormation and SAM templates and the scripts. Validate with `cfn-lint` and `sam validate`. Nothing is deployed.
- Phase C: deploy in five layers. (1) network, data, auth. (2) images to ECR, then alb, compute, edge, and upload the frontend with a generated `config.json`. (3) events. (4) daily summary. (5) pipeline and monitoring. Run the layer's checkpoint after each one.
- Phase D: load test, delete and rebuild test, security check, evidence, README and technical docs.

Rules for every phase:

1. Run the phase's checkpoint yourself and show the real output before saying the phase is done. If it fails, fix it and run it again.
2. Make small commits with clear messages. Commit when a checkpoint passes.
3. After each checkpoint passes, save proof into `docs/evidence/<phase>/` as timestamped text output or a PNG named by what it proves. Keep `docs/evidence/EVIDENCE.md` as an index that maps each file to the requirement it proves.
4. Write clean, commented, tested code. Use AWS SDK v3 only. Add unit tests for business rules.
5. If something is ambiguous, pick the simplest option that meets this file, say which you picked, and continue. Ask only when a decision is expensive or cannot be undone.
6. Never add Co-Authored-By lines, 'Generated with Claude' text or any AI attribution to commits, PRs or files.

## Checkpoints

- Phase A: `npm test` passes. In docker compose, a curl places an order, returns a pickup code, and marking it Ready changes its status. Status cannot go backwards. A fourth open order is rejected.
- Phase B: `cfn-lint` and `sam validate` pass on every template.
- Layer 1: a college-email sign-up works, a non-college email is rejected, and all four tables exist.
- Layer 2: an order placed in the browser through CloudFront returns a pickup code. No token gives 401. Rapid spamming gives 429. A student token on the status route gives 403.
- Layer 3: staff marks an order Ready and that student's banner appears in under 2 seconds. The staff board updates live. A forced failure lands in the DLQ and the alarm email arrives.
- Layer 4: invoking the summary Lambda sends the email and writes a row to `cafe-summaries`.
- Layer 5: a push to main redeploys the service on its own and all 6 alarms exist.
- Phase D: load test with 100 concurrent users shows ECS scaling from 1 to 4 tasks and 95% of requests under 500 ms. `teardown.sh` then `deploy.sh` rebuilds everything from code and the time is recorded.

## Things only the human can do (ask clearly when you reach them)

- Provide working AWS credentials in the terminal and confirm which account is ours.
- Approve the GitHub connection in the AWS console (CodeConnections), once, in Layer 5.
- Confirm the SNS email subscriptions (admin summary and alarm emails).
- Confirm the college email domain.
- Take console screenshots (CloudWatch dashboard, CodePipeline run, ECS scaling graph) unless a browser tool is available.

## Definition of done

The live demo works from a fresh browser: sign up, order, staff taps Ready, the banner appears. Everything is deployed from code, the pipeline deploys on push, all evidence is saved, the docs are written, and unused resources are torn down after the presentation.
