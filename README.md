# Campus Cafe Food Ordering System on AWS

DSO303 (AWS cloud architecture) final project, College of Science and Technology, Royal University of Bhutan.
Team: Kanisa Pradhan, Namgyel Wangchuk, Tenzin Namgay.

## What it is

Students sign in with a college email, view the cafe menu and place a pickup order. Canteen staff watch new orders arrive on a live board and move each one through Placed, Preparing, Ready and Collected. The student's screen shows a green banner and plays a sound when the order is Ready. Every evening the admin is emailed a sales summary. Payment is at pickup.

![As-built architecture](docs/screenshots/61-architecture-as-built.png)

## Architecture

A static site on S3 behind CloudFront calls `/api/*`, which goes through an API Gateway HTTP API (Cognito token check, throttling) and a VPC Link to an internal load balancer and two ECS Fargate services (menu and order, Node.js 24 on ARM64) in two Availability Zones, with no NAT Gateway. One DynamoDB write per order drives the live updates: Streams → EventBridge Pipes → SQS FIFO (with a dead letter queue) → Lambda → WebSocket API. EventBridge Scheduler runs a summary Lambda at 8 pm Thimphu time that publishes to SNS. CodePipeline and CodeBuild deploy on push; CloudWatch, CloudTrail, IAM and Parameter Store cover operations. Nine CloudFormation stacks define it all.

| Document | Contents |
| --- | --- |
| [docs/TECHNICAL.md](docs/TECHNICAL.md) | As-built design, data model, API, security, deployment, testing, limitations |
| [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) | Every requirement, its proof, and what is not fully met |
| [docs/DEMO.md](docs/DEMO.md) | Demo script and checklist |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Stacks, parameters and exports |
| [docs/LOADTEST.md](docs/LOADTEST.md), [docs/SECURITY.md](docs/SECURITY.md), [docs/COST.md](docs/COST.md) | Load test, security review, cost |
| [docs/screenshots/INDEX.md](docs/screenshots/INDEX.md), [docs/evidence/EVIDENCE.md](docs/evidence/EVIDENCE.md) | Screenshots and saved proof |
| [docs/PLAN.md](docs/PLAN.md), [CLAUDE.md](CLAUDE.md) | Phase log and project rules |

## Prerequisites

| To | You need |
| --- | --- |
| Run locally | Node.js 24, Docker, curl, jq |
| Browser checks | the above, and `npx playwright install chromium` |
| Validate or deploy | AWS CLI (signed in), SAM CLI, cfn-lint, jq, Node.js 24, Docker (ARM64, for example Apple Silicon) |

After cloning, install the commit-msg hook (git does not share hooks between clones). It removes AI attribution lines and keeps human co-authors.

```sh
sh scripts/setup-hooks.sh
npm run install:all       # root tools, both services and the Lambdas
```

## Run locally

Nothing here uses AWS.

```sh
docker compose up --build     # DynamoDB Local, tables and both services
scripts/local-smoke.sh        # second terminal: seeds the menu, runs the API checkpoint
npm run dev:frontend          # then open http://127.0.0.1:18430
docker compose down           # stop (local data is in memory and is discarded)
```

| Service | Address |
| --- | --- |
| Frontend dev server | http://127.0.0.1:18430 |
| DynamoDB Local | http://127.0.0.1:18431 |
| order-service | http://127.0.0.1:18432 |
| menu-service | http://127.0.0.1:18433 |

Locally the services run with `AUTH_MODE=local`, which takes the identity from the `x-test-user`, `x-test-email` and `x-test-groups` headers (it refuses to start on ECS). The page offers **Dev login**: pick a name and a role, using one tab for a student and another for staff. There is no local WebSocket, so a local run exercises the polling fallback. To load the menu on its own: `docker compose exec menu-service node scripts/seed-menu.js`.

## Deploy

The account is shared: the scripts only touch resources named `cafe-` or tagged `Project=cafe`. Running resources cost money.

```sh
scripts/validate.sh                       # checks every template; creates nothing
ADMIN_EMAIL=you@example.edu scripts/deploy.sh all
AWS_REGION=us-east-1 node services/menu/scripts/seed-menu.js
```

Or one layer at a time: `layer1` (network, data, auth), `layer2` (images, load balancer, services, edge, frontend), `layer3` (events; needs `ADMIN_EMAIL` the first time), `layer4` (sends one summary), `layer5` (pipeline, monitoring). `deploy.sh` is safe to repeat; `CAFE_YES=1` skips the confirmation and `CAFE_ACCOUNT_ID` stops it in any other account.

Two steps need a person:

1. **Confirm the SNS subscription email**, or no summary or alarm arrives.
2. **Approve the GitHub connection**: console → Developer Tools → Settings → Connections → `cafe-github` → Update pending connection. Then `aws codepipeline start-pipeline-execution --region us-east-1 --name cafe-pipeline`.

Test users (passwords are typed, never stored):

```sh
export STUDENT_EMAIL=... STAFF_EMAIL=...
read -rs STUDENT_PASSWORD && export STUDENT_PASSWORD
read -rs STAFF_PASSWORD && export STAFF_PASSWORD
scripts/create-test-users.sh
```

## Tear down

```sh
scripts/teardown.sh                 # asks you to type "delete cafe"; keeps cafe-budgets
node scripts/check-leftovers.js     # reads only: confirms nothing is left
```

All data and user accounts are lost, and the site gets a new address when rebuilt. The last teardown took about 39 minutes and the rebuild 22 and a half.

## Pipeline

A push to `main` runs lint and tests, builds both ARM64 images (tagged with the commit id), rolls out both ECS services and publishes the frontend. A push that only changes files under `docs/` does not start it. **It does not deploy the Lambdas or the CloudFormation stacks**: use `scripts/deploy.sh` for those.

## Tests

| Command | What it checks | Last result |
| --- | --- | --- |
| `npm test` and `npm run lint` | unit tests for both services and the Lambdas | 187 passed |
| `scripts/test/run.sh` | scripts against a fake AWS | 68 passed |
| `scripts/validate.sh` | templates | 10 templates, 0 failures |
| `scripts/local-smoke.sh` | business rules through the local API | 38 passed |
| `npm run ui:check` | Cognito and WebSocket page behaviour, faked | 19 passed |
| `npm run ui:evidence` | local browser checkpoint; saves screenshots to `docs/evidence/phase-a/` | 29 passed |
| `scripts/smoke.sh` | deployed: 401, order, 403, throttling | 10 of 10 |
| `CAFE_URL=https://… node scripts/check-ui-aws.js` | deployed, in a real browser | 11 of 11 |
| `node scripts/check-events-aws.js live` (also `stale`, `broken`) | WebSocket and event path | 19 of 19 |
| `scripts/check-dlq-aws.sh` | dead letter queue and alarm (about 15 minutes) | passed |
| `node scripts/security-check.js` | reads only | 91 pass, 13 findings, 0 fail |
| `scripts/check-drift.sh` | changes made outside CloudFormation (reads only) | |

Load test:

```sh
export LOAD_PASSWORD="Aa1-$(openssl rand -hex 16)"   # throwaway, kept only in this shell
node scripts/loadtest.js setup && node scripts/loadtest.js run && node scripts/loadtest.js watch
node scripts/loadtest.js cleanup
```

The load target in the project brief (100 users scaling 1 to 4 tasks with p95 under 500 ms) is **only partly met**: see [docs/LOADTEST.md](docs/LOADTEST.md).

## Cost

About $1.30 on a normal day and $1.10 when idle (estimates; the tasks stop from 22:00 to 07:00 Thimphu time). About $39 if left running for 30 days. Budgets alert at $30 and $60. After a teardown it costs nothing. See [docs/COST.md](docs/COST.md).

## Repository layout

| Path | Contents |
| --- | --- |
| `services/menu`, `services/order` | Express services, Dockerfiles, unit tests |
| `lambdas/` | `signup`, `ws-authorizer`, `ws-connect`, `ws-disconnect`, `notifier`, `summary`, with tests |
| `frontend/` | plain HTML, CSS and ES modules, no build step (`index.html` students, `staff.html` staff); menu drawings are inline SVG, with bundled and staff-uploaded photos and no remote fonts |
| `infra/` | one CloudFormation or SAM template per stack, `budgets.yaml`, two buildspecs |
| `scripts/` | deploy, teardown, checks, load test |
| `docs/` | documents, screenshots, evidence |
| `docker-compose.yml` | local stack |

## Known limitations

- **The 3 open order limit is not strict by design.** order-service checks the `byStudent` index and then writes. It handles each student's requests one at a time inside a task. On the deployed system with one task it held, including 10 simultaneous requests, but with several tasks, or if the index lags, simultaneous requests from one student can go over 3.
- No X-Ray tracing. Staff can choose a photo only when adding an item.
- Self sign-up has not been run end to end on the deployed system. Menu editing (add, edit, mark unavailable, delete), the 3 order limit and the polling fallback have been proven there.
- A live student page shows an order placed on another device only after its status next changes, or after a reload.
- Menu sections, descriptions and drawings are worked out in the browser from the item name; the menu table stores only name, price and availability.
- Eight sample menu items have a bundled photo; Kewa Datshi, and any item without one, shows a drawing. Names are listed in `frontend/images/README.md`. Milk tea and butter tea currently share the same picture.

The full list is in [docs/TECHNICAL.md](docs/TECHNICAL.md#known-limitations).
