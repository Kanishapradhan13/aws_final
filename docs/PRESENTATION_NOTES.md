# Presentation notes: 12 slides

Paths are relative to `docs/`. Details are in [REPORT.md](REPORT.md). The live demo script is [DEMO.md](DEMO.md).

## 1. Title

**Message:** Order ahead, and know the moment your food is ready.
**Image:** `evidence/phase-e-upload/20261129-151948Z-aws-student-menu-bundled-photos.png` (crop above the "kewa datsi" test item)

- A student page and a staff page, live on AWS. `evidence/phase-e-upload/20261129-155727Z-post-pipeline-browser.txt`
- 10 CloudFormation stacks, 127 resources, `us-east-1`. `architecture/INVENTORY.md`
- Code: <https://github.com/Kanishapradhan13/aws_final> (`../README.md`)

## 2. Problem and objectives

**Message:** Ordering ahead moves the wait out of the break.
**Image:** `evidence/phase-e-upload/20261129-151948Z-cloudfront-student-ready-by-websocket.png`

- Problem: queues, late students, no record of sales. `REPORT.md` section 2 (from the proposal)
- Objectives: order online, live alert, staff board, daily summary. `REPORT.md` section 2
- No SMS and no online payment, on purpose. `REQUIREMENTS.md` (S11)

## 3. What we achieved

**Message:** Most requirements are met, and we say which are not.
**Image:** none; show the status table from `REPORT.md` section 3

- 45 of 57 met, 8 partial. `REQUIREMENTS.md`
- X-Ray is missing. `REQUIREMENTS.md` (O5)
- Seen since: the 20:00 summary and the 07:00 start. `evidence/phase-f/20261130-031715Z-scheduled-summary-observed.txt`, `evidence/phase-f/20261130-031715Z-morning-start-observed.txt`

## 4. Architecture

**Message:** Private services behind one front door, with no NAT Gateway.
**Image:** `architecture/runtime.png`

- CloudFront, HTTP API, VPC Link, internal load balancer, Fargate. `architecture/INVENTORY.md`
- Two public subnets in two zones; no NAT Gateway. `evidence/phase-c1/20261128-184017Z-network-subnets-security-groups.txt`
- Token required and requests throttled (50 a second, burst 100). `screenshots/57-cli-api-routes-and-stages.png`

## 5. A student orders

**Message:** One safe write creates an order.
**Image:** `evidence/phase-e-upload/20261129-151948Z-cloudfront-student-pickup-code.png`

- Prices come from the menu table, never the browser. `evidence/phase-a/20261128-164838Z-a2-local-smoke.txt`
- Daily pickup code from an atomic counter. `evidence/phase-d2a/20261129-001135Z-rebuild-smoke.txt`
- At most 3 open orders (held with one task, including 10 at once). `evidence/phase-d3/20261129-084005Z-open-order-limit.txt`

## 6. Live updates

**Message:** One database write updates everyone.
**Image:** `evidence/phase-e-upload/20261129-151948Z-cloudfront-staff-board-websocket.png`

- Streams, Pipes, FIFO queue, notifier, WebSocket. `screenshots/28-console-eventbridge-pipe.png`
- Ready banner in 825 ms and 1,310 ms. `evidence/phase-c3/20261128-195828Z-browser-ready-banner-over-websocket.txt`, `evidence/phase-d2a/20261129-001135Z-rebuild-browser.txt`
- Failures are kept: dead-letter queue and alarm tested. `screenshots/53-cli-dead-letter-test.png`

## 7. Daily summary

**Message:** The manager gets the day's numbers without asking.
**Image:** `screenshots/54-cli-summary-result.png`

- Scheduler at 20:00 Thimphu; scheduled run seen at 20:00:19. `evidence/phase-f/20261130-031715Z-scheduled-summary-observed.txt`
- Totals matched a second query. `evidence/phase-c4/20261128-204418Z-summary-run-1-row-and-publish.txt`
- SNS counted the delivery; **do not say a person received it** until you have that screenshot. `evidence/phase-f/20261130-031715Z-scheduled-summary-observed.txt`

## 8. Delivery and rebuild

**Message:** A push deploys it, and code can rebuild all of it.
**Image:** `architecture/delivery.png`

- Source, Build (lint, tests, images), Deploy. `screenshots/21-console-codepipeline.png`
- Rebuilt from code in 22 min 34 s. `evidence/phase-d2a/20261129-001135Z-rebuild-deploy-all.txt`
- Afterwards: smoke 10/10, browser 11/11, WebSocket 19/19. `evidence/phase-d2a/20261129-001135Z-rebuild-smoke.txt`

## 9. Security

**Message:** Only what is needed can reach each part.
**Image:** `architecture/security.png`

- College domain rule; other addresses rejected. `evidence/phase-c1/20261128-184017Z-signup-non-college-rejected.txt`
- Security groups form a chain; the load balancer is internal. `evidence/phase-d2a/20261129-001135Z-security-check-after-fixes.txt`
- 91 pass, 13 findings, 0 fail; no WAF or MFA, and HTTP inside the VPC. `SECURITY.md`

## 10. Testing and load

**Message:** It held under load, but our target was wrong.
**Image:** `screenshots/46-load-test-summary.png`

- 100 users: 7,252 requests, 0 errors, 21 ms p95 at the API (856 ms from Bhutan). `evidence/phase-d1/20261128-214620Z-load-realistic-100-users.txt`
- 100 users needed 1 task; menu reached 4 at 500 users. `evidence/phase-d1/20261128-214620Z-load-scale-server-metrics.txt`
- 502 errors found and fixed (0 in a 300 user run). `evidence/phase-d2a/20261129-001135Z-load-502-before-and-after.txt`

## 11. Monitoring and cost

**Message:** About a dollar a day, watched by six alarms.
**Image:** `screenshots/30-console-cloudwatch-dashboard.png`

- 6 alarms, all OK on 30 November. `evidence/phase-f/20261130-031715Z-running-state.txt`
- Estimated $1.30 a day; budgets $30 and $60. `COST.md`, `evidence/phase0/20261128-221400-budgets-deployed-with-alerts.txt`
- Tasks stop at 22:00 and start at 07:00. `evidence/phase-f/20261130-031715Z-morning-start-observed.txt`

## 12. Limits, next steps and thanks

**Message:** We know what to improve.
**Image:** `screenshots/47-load-scaling-over-time.png` (slow scale out)

- Not built: X-Ray. Not proven: college self sign-up, sound on the live site. `REQUIREMENTS.md`
- Next: strict order limit, caching, faster scaling, MFA, custom domain. `REPORT.md` section 10
- Each member's contribution. `REPORT.md` section 11 (to fill in)
