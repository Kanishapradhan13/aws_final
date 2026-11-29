# DSO303 Cafe Ordering: Build Plan and Progress Log

Keep this file as the single source of truth for the order of work. If anything in a chat seems to disagree with it, this file wins. Update the status column and the log as each phase finishes.

## Project facts

| Item | Value |
| --- | --- |
| Project | Campus Cafe Food Ordering System on AWS (DSO303 final, 35% of module) |
| Team | Kanisa Pradhan, Namgyel Wangchuk, Tenzin Namgay |
| Repo | https://github.com/Kanishapradhan13/aws_final |
| AWS account | 589045388436 (IAM user in use: Namgyel) |
| Region | us-east-1 |
| Site | https://d2gtolk77d9qq0.cloudfront.net (changes whenever cafe-edge is recreated) |
| Resource prefix and tag | `cafe-` and `Project=cafe` |
| Budget | $200 credits, hard cap $60. Budgets `cafe-warning` $30 and `cafe-cap` $60, alerts at 80% and 100% actual, plus 100% forecast on `cafe-cap` |
| Runtime | Node.js 24, Lambda `nodejs24.x`, ARM64 everywhere (Apple Silicon Mac) |
| Frontend | Plain HTML, CSS and JavaScript, no build step |
| Commits | No Co-Authored-By or any AI attribution. A commit-msg hook strips it (install with `sh scripts/setup-hooks.sh`). |

## Architecture in one paragraph

Browser, CloudFront (S3 site plus `/api/*`), HTTP API with Cognito JWT, VPC Link, internal ALB, then menu-service and order-service on ECS Fargate (public subnets, no NAT). order-service makes one DynamoDB write to `cafe-orders`. Streams, EventBridge Pipes, SQS FIFO (with DLQ) and the Notifier Lambda push live updates over an API Gateway WebSocket API to the right student and the staff board. EventBridge Scheduler runs the daily summary Lambda at 8 pm Asia/Thimphu, which emails the admin through SNS. CodePipeline and CodeBuild deploy on push. CloudFormation (9 stacks) defines everything. CloudWatch, X-Ray, CloudTrail, KMS, IAM and SSM cover monitoring and security. Full detail is in CLAUDE.md.

## Phases in order

| # | Phase | Goal | Checkpoint to pass | Status |
| --- | --- | --- | --- | --- |
| 0 | Prepare | Tools, repo layout, settings, CLAUDE.md rules, budget alerts | All tools found (node 24, docker, aws, sam, cfn-lint, git). Budgets `cafe-warning` and `cafe-cap` exist. No Co-Authored-By in `git log -1 --format=full`. | Done |
| A | Develop app locally | menu-service, order-service, 6 Lambdas, frontend, unit tests | `npm test` passes. In docker compose a curl places an order, gets a pickup code, marks it Ready. Status cannot go backwards. A 4th open order is rejected. | Done locally (A1 services, A2 Lambdas, frontend, dev server). Cognito, WebSocket and Lambdas not yet run on AWS |
| B | Infrastructure code | 9 CloudFormation and SAM stacks, deploy, teardown, smoke scripts | `cfn-lint` and `sam validate` pass on every template | Done: templates and scripts written and validated. Nothing deployed |
| C1 | Deploy layer 1 | network, data, auth | College-email sign-up works, other emails rejected, 4 tables exist | Done: 4 tables exist, a non-college sign-up is rejected, and a college account is confirmed |
| C2 | Deploy layer 2 | Images to ECR, alb, compute, edge, frontend and `config.json` | Browser order through CloudFront returns a pickup code. No token gives 401, spam gives 429, student on status route gives 403. | Done: checkpoint passed through CloudFront (curl and browser), 401, 403, 429 |
| C3 | Deploy layer 3 | events: Streams, Pipes, SQS FIFO, DLQ, WebSocket, Notifier | Staff taps Ready and the student banner appears in under 2 s. Staff board updates live. Forced failure reaches the DLQ and the alarm email arrives. | Done: banner 825 ms in the browser, DLQ and alarm verified. Receipt of the alarm email still to be confirmed by a person |
| C4 | Deploy layer 4 | Daily summary Lambda, Scheduler, SNS | Manual invoke sends the email and writes a row to `cafe-summaries` | Done: two manual runs, totals match, both emails shown as delivered by SNS metrics. Receipt still to be confirmed by a person |
| C5 | Deploy layer 5 | pipeline and monitoring | Push to main redeploys on its own. All 6 alarms exist. | Done: a push to main redeployed both services and the frontend, all 6 alarms exist |
| D | Prove and document | Load test, rebuild test, security check, evidence, README, technical docs, final diagram | 100 users scale ECS 1 to 4 tasks and 95% of requests under 500 ms. `teardown.sh` then `deploy.sh` rebuilds from code. | Part 1 done: image findings fixed, load test run, security check run. Load checkpoint only partly met (see docs/LOADTEST.md). Part 2a done: findings fixed, test data cleared, deleted and rebuilt from code (teardown 38 min 45 s, rebuild 22 min 34 s). Part 2b done: documents and screenshots |
| E | Present | Live demo, recorded backup, evidence slides | Demo works from a fresh browser: sign up, order, Ready, banner | Not started |
| F | Tear down | Run `teardown.sh`, confirm nothing named `cafe-` remains | Console shows no `cafe-` resources | Not started |

## Rules for every phase

1. Do only the phase we are on. Never jump ahead.
2. Run the checkpoint and show real output before calling the phase done.
3. Commit when a checkpoint passes. Small commits, clear messages, no AI attribution.
4. Save proof into `docs/evidence/<phase>/` and update `docs/evidence/EVIDENCE.md`.
5. Only touch `cafe-` resources. The AWS account is shared.
6. Before ending any session, state what is running and its daily cost.
7. Switch Claude Code out of auto mode before Phase C so it asks before creating or deleting AWS resources.

## Things only a human can do

- Keep AWS login working in the terminal (`aws login`, then `aws sts get-caller-identity`).
- Approve the GitHub connection in the AWS console during C5.
- Confirm SNS email subscriptions (admin summary and alarms).
- Take console screenshots (CloudWatch dashboard, CodePipeline run, ECS scaling graph).
- Tell Namgyel his IAM user is being used, or switch to your own login.

## Cut list if time runs short

Cut in this order: X-Ray and ADOT sidecar, food photo upload, scheduled scale to 0 at 10 pm. Never cut: the order path, the event path, the pipeline, CloudFormation.

## Decisions already made (do not reopen without a reason)

- WebSocket in-app alerts for students. SNS email only for the admin summary and alarms.
- No NAT Gateway, EKS, RDS, EC2 or Secrets Manager.
- Two public subnets in two AZs, because an ALB requires it. This replaces the "no Availability Zones" answer in the old Reference Guide.
- Node.js 24 not 20, because the Lambda `nodejs20.x` runtime was deprecated on April 30, 2026.
- ARM64 for Fargate, Lambdas and CodeBuild.
- Slides use the `cafe-` prefix, so the build uses `cafe-`, not `canteen-`.
- 9 CloudFormation stacks to match slide 3: network, data, auth, alb, compute, events, edge, pipeline, monitoring.
- Evidence is captured as we go into `docs/evidence/`.
- The Lambda code bucket lives in `cafe-data`, so that no extra stack is needed.
- The pipeline deploys the services and the frontend. Lambdas and stacks are deployed by `scripts/deploy.sh`.
- The user pool email attribute is immutable.
- Table names and the WebSocket endpoint are in Parameter Store under `/cafe/`. ECS injects them; Lambdas get them from CloudFormation.
- One single-region CloudTrail trail (`cafe-trail`) is in `cafe-monitoring`.
- College email domain (resolved 2026-11-28): `rub.edu.bt`, passed as the comma-separated `ALLOWED_EMAIL_DOMAINS` parameter.
- The 3 open order race is accepted as a known limitation and documented in the README. No code change.

## Known loose ends

- The Word proposal doc is outdated (it still describes SNS email to students). Slides, JSON diagram and Reference Guide are the source of truth.
- The exported diagram has overlapping labels, unclean step numbers and no second AZ. Fix before the final report.
- Reference Guide "Decision 7" and "No Availability Zones" answer must be rewritten for two AZs.
- Reference Guide and diagram still say `canteen-`. Update to `cafe-`.

- A1: the 3 open order limit is enforced by querying `byStudent` and queueing each student's requests inside one task. With several ECS tasks, or `byStudent` lag, parallel requests can still exceed 3. Accepted as a known limitation (see README).
- A1: Cognito access tokens carry no `email` claim. The frontend should send the ID token, or `studentEmail` will be empty.

## Notes for Phase C (from B)

Validation cannot prove these. Check each at its layer:

- C1 (confirmed): the IAM user could create everything in layer 1.
- Closed (seen in D1): a college address account is CONFIRMED with a verified email in the user pool, so sign-up with a confirmation code works.
- C2 (confirmed): the first `cafe-compute` deployment with `DeployServices=false` works before `cafe-alb` exists.
- C2 (confirmed): the default smoke settings produced 429s (151 of 600 requests).
- C3 (confirmed): the notifier parses the real Pipes message unchanged, and the pipe and WebSocket permissions work.
- C3 (confirmed): `cafe-monitoring` is deployed and the subscription is confirmed.
- A disabled queue trigger can keep delivering for about 30 seconds after Lambda reports `Disabled`.
- Use `scripts/check-drift.sh` for drift. Raw CloudFormation detection reports `DailySummarySchedule` as DELETED because it looks outside its schedule group; the script rechecks it.
- Test scripts that run on this machine need a longer Node connect timeout (round trip to us-east-1 is about 300 ms).
- C5 (confirmed): CodeBuild and the ECS deploy action have the permissions they need. First full run took about 4.5 minutes.
- Pushes that only change `docs/**` do not start the pipeline (added in D1).
- After a pipeline deployment, `check-drift.sh` reports the two services' task definitions as drifted. That is expected: the ECS deploy action registers new revisions. Running `deploy.sh layer2` brings the stack back in line with the current commit.
- C4 (confirmed): `cafe-summary-missed` returned to OK about 25 seconds after the first successful run.
- Each summary run sends an email, including a manual run or a scheduler retry. The saved row is overwritten, so totals never double.
- The account allows only 10 concurrent Lambda runs. The notifier is capped at 3.
- Cognito's built-in email sender is limited to about 50 messages a day. Create demo users with `scripts/create-test-users.sh`.
- D1 load test: not met as written. 100 users stay on 1 task; `menu` reached 4 and `order` 3 under heavier load; p95 was 21 ms on the server and 856 ms from Bhutan for 100 users.
- D1 left 4,100 load test orders dated 2026-11-29, 2 of them still Placed. They are included in that day's summary and sales figures.
- Open from D1: 502s under overload (check the Node keep-alive timeout), cache the menu, limit order history, add security headers, TLS only bucket policies and a read only root filesystem.
- X-Ray: the sidecar can be turned on, but the services are not instrumented, so no traces would appear yet.
- `cafe-alb` cannot be deleted alone (other stacks import from it). CLAUDE.md suggests doing so; use teardown or scale to 0 instead.

- C2 (confirmed): tasks start with the table names injected from Parameter Store.
- Fixed in D1: the image scan findings, by `apk upgrade` in both Dockerfiles.
- The services are stopped from 22:00 to 07:00 Thimphu time, so no ordering works then. Check this before any demo.

## Temporary change: scheduled scaling suspended (2026-11-29, 20:47 to 21:57 Thimphu, resumed)

For the photo upload work, `ScheduledScalingSuspended` was set to `true` on both ECS scalable targets, so the 22:00 stop and the 07:00 start do not run and the tasks stay up. CPU auto scaling stays on. The tag `demo-backup` (commit 580d0f3) is the version to return to. Resume with:

```sh
for s in menu order; do
  aws application-autoscaling register-scalable-target --region us-east-1 --service-namespace ecs \
    --scalable-dimension ecs:service:DesiredCount --resource-id service/cafe-cluster/cafe-$s-service \
    --suspended-state ScheduledScalingSuspended=false
done
```

If scaling is resumed after 22:00, that night's stop has been missed: the tasks run until the next 22:00 unless capacity is set to 0 by hand (see [COST.md](COST.md#saving-money)).

## Progress log (add one line per session)

- 2026-11-28: Repo cloned. AWS CLI logged in. Docker running. Node 24 installed after finding node@20 disabled and nodejs20.x deprecated. Phase 0 prompt in progress. Budgets not yet created.
- 2026-11-28: Installed SAM CLI 1.174.1 and cfn-lint 1.61.0. Wrote `infra/budgets.yaml` (passes cfn-lint and sam validate). Activated the `Project` cost allocation tag. Budgets stack not deployed: waiting for alert emails.
- 2026-11-28: Chose budgets `cafe-warning` $30 and `cafe-cap` $60. Added and tested the local commit-msg hook (`.git/hooks`, not shared through git, so each clone needs its own).
- 2026-11-28: Added `scripts/setup-hooks.sh`. Phase 0 done except deploying the `cafe-budgets` stack.
- 2026-11-28: Deployed `cafe-budgets` with one alert email and confirmed both budgets. Phase 0 done.
- 2026-11-28: Phase A1 done: both services, Dockerfiles, docker compose, smoke script. 103 unit tests, lint and 38 smoke checks pass locally. Local ports 18431 (DynamoDB), 18432 (order), 18433 (menu).
- 2026-11-28: Phase A2 done: 6 Lambdas, frontend, dev server, browser scripts. 183 unit tests, lint, 38 API smoke checks, 26 local browser checks and 19 mocked Cognito and WebSocket checks pass. College domain set to `rub.edu.bt`.
- 2026-11-28: Phase B done: 9 stack templates, deploy, teardown, smoke and user scripts, ARCHITECTURE.md and COST.md. cfn-lint, sam validate and validate-template pass on all 10 templates; 44 script tests pass against a fake AWS. Nothing deployed. Estimate about $1.30 a day.
- 2026-11-28: Added CloudTrail (monitoring) and SSM parameters injected into ECS tasks. All 10 templates validate, 50 script tests pass. Nothing deployed.
- 2026-11-29: Phase C1: deployed cafe-network, cafe-data and cafe-auth with `deploy.sh layer1` (275 s, no failures). Verified tables, indexes, stream, TTL, groups, immutable email and rejection of a gmail sign-up. No users created. Standing cost about $0 a day.
- 2026-11-29: Phase C2: `deploy.sh layer2` succeeded first time (739 s). Site https://d195usxgoze6we.cloudfront.net (deleted in D2a; now https://d2gtolk77d9qq0.cloudfront.net). Smoke 10 of 10 and browser check 7 of 7 pass, targets healthy, two test orders in cafe-orders. Test users cafe.student@example.com and cafe.staff@example.com. No application or template changes needed. About $1.05 a day.
- 2026-11-29: Phase C3: deployed cafe-events and cafe-monitoring. Fixed the export lookup in common.sh (the account passed 100 exports). WebSocket auth, live pushes, 410 cleanup, orders with the notifier off, DLQ after 3 receives and the DLQ alarm all verified; state restored. 6 alarms, dashboard and CloudTrail exist. About $1.10 a day.
- 2026-11-29: Phase C4: added `scripts/check-drift.sh` (8 stacks in sync). Ran the daily summary twice: 14 orders, Nu 460, one DATE# row, alarm back to OK. 63 script tests pass. About $1.10 a day.
- 2026-11-29: Phase C5: GitHub connection approved. This commit triggers the first full pipeline run.
- 2026-11-29: Phase C5: deployed cafe-pipeline, connection approved. Push of ea4223d ran all stages successfully; both services moved to revision 2 and stayed healthy, frontend synced and invalidated. Smoke 10 of 10, browser 9 of 9, events 19 of 19. About $1.10 a day plus about $0.03 a push.
- 2026-11-29: Phase D part 1: images have no scan findings, docs only pushes skip the pipeline, three load runs, security check 83 pass, 16 findings, 0 fail. About $1.06 spent since the first deployment (estimate).
- 2026-11-29: Phase D part 2a: fixed the 502s (0 in a 300 user run), added security headers, HTTPS only bucket policies and read only container filesystems (91 pass, 13 findings, 0 fail). Cleared test data. `teardown.sh` left nothing named cafe- but the budgets (2325 s, cafe-edge needed the built in retry); `deploy.sh all` rebuilt all 9 stacks with no code changes (1354 s). Then menu seed, two test users, GitHub connection and email subscription approved by a person, smoke 10 of 10, browser 11 of 11, WebSocket 19 of 19, one pipeline run. Site is now https://d2gtolk77d9qq0.cloudfront.net. The teardown deleted all Cognito accounts, so real users must sign up again. About $1.10 a day.
- 2026-11-29: Phase D part 2b: REQUIREMENTS.md (57 requirements: 40 met, 11 partial, 1 changed, 2 configured only, 2 missing, 1 not due), TECHNICAL.md, DEMO.md, README.md, and screenshots of the live site, the console, CloudWatch, the command line proofs and both architecture diagrams (docs/screenshots/INDEX.md). One test order for the live site shots. No application code or AWS setting changed. About $1.10 a day.
- 2026-11-29: Phase D part 3: on the live site, menu management 17 of 17 (student gets 403), 3 open order limit 12 of 12 (10 simultaneous orders gave 3, one task), polling fallback 10 of 10 (polls 15.3 to 15.8 s apart). Two earlier polling attempts failed through mistakes in the test script and are kept as evidence. All test data removed. The staff test user's password was reset on request. No code or template changes.
- 2026-11-29: Phase E: menu photo upload (private bucket in cafe-edge, `/images/menu/*`, staff-only signed POST, browser resize). Menu task role gained `dynamodb:GetItem` and put/delete under `menu/`. On AWS: upload 27 of 27, smoke 10 of 10, browser 11 of 11, WebSocket 17 of 19 (two open browser pages). Test items, photos and orders removed. Both test passwords reset on request. About $1.10 a day, unchanged.
- 2026-11-29: Phase E follow up: pipeline run for 389a458 succeeded; upload 27 of 27 (second run), smoke 10 of 10 and browser 11 of 11 on it. Scheduled scaling resumed at 21:57; the 22:00 stop was observed (both services 0 of 0).
