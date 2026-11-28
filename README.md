# aws_final
## Cafe Food Ordering System on AWS

DSO303 final project (Royal University of Bhutan). Students order from a cafe menu for pickup; canteen staff track orders live. See [CLAUDE.md](CLAUDE.md) for the architecture, decisions and working rules.

## Setup

After cloning, install the git commit-msg hook (git does not share hooks between clones):

```sh
sh scripts/setup-hooks.sh
```

The hook removes AI attribution lines from commit messages and keeps human co-authors.

## Known limitations

- **The 3 open order limit is not strict under load.** order-service checks the `byStudent` index and then writes the order. It handles each student's requests one at a time inside a task, but with several ECS tasks, or if the index lags behind a write, simultaneous requests from one student can go over 3.

## Deploy to AWS

All five layers are deployed (see [docs/PLAN.md](docs/PLAN.md)). Stacks are described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and running costs in [docs/COST.md](docs/COST.md). Needs the AWS CLI, SAM CLI, cfn-lint, jq, Node 24 and Docker.

```sh
scripts/validate.sh                  # checks every template; creates nothing
scripts/check-drift.sh               # was anything changed outside CloudFormation? (reads only)
scripts/test/run.sh                  # tests the scripts against a fake AWS
scripts/deploy.sh layer1             # network, data, auth
scripts/deploy.sh layer2             # images, load balancer, services, edge, frontend
AWS_REGION=us-east-1 node services/menu/scripts/seed-menu.js   # sample menu
ADMIN_EMAIL=you@example.edu scripts/deploy.sh layer3           # events
scripts/deploy.sh layer4             # run the daily summary once (sends the email)
scripts/deploy.sh layer5             # pipeline and monitoring
scripts/deploy.sh all                # all five in order
```

- `deploy.sh` is safe to run again. It asks for confirmation (`CAFE_YES=1` skips it), and `CAFE_ACCOUNT_ID` makes it stop in any other account. Run it with no arguments to see every option.
- **Confirm the SNS subscription email** after layer 3, or no summary or alarm will arrive.
- **Approve the GitHub connection** once after layer 5, in the console under Developer Tools > Settings > Connections.
- The alarms live in `cafe-monitoring`. To have them before layer 5 (for the layer 3 dead letter check), run `scripts/deploy.sh monitoring` after layer 3.

**What the pipeline deploys:** a push to `main` runs lint and tests, builds and deploys both services, and publishes the frontend. A push that only changes files under `docs/` does not start it. **It does not redeploy the Lambdas or the CloudFormation stacks**: use `scripts/deploy.sh` for those.

### Test users and smoke test

```sh
export STUDENT_EMAIL=... STAFF_EMAIL=...
read -rs STUDENT_PASSWORD && export STUDENT_PASSWORD   # typed, not stored in history
read -rs STAFF_PASSWORD && export STAFF_PASSWORD
scripts/create-test-users.sh
scripts/smoke.sh                     # 401, order through CloudFront, 403, throttling
CAFE_URL=https://... node scripts/check-ui-aws.js   # the same order flow in a real browser
node scripts/check-events-aws.js live    # WebSocket sign-in and live status pushes (also: stale, broken)
scripts/check-dlq-aws.sh             # poisoned message to the dead letter queue and its alarm (about 15 minutes)
```

### Remove everything

```sh
scripts/teardown.sh                  # asks you to type "delete cafe"; keeps cafe-budgets
```

## Load test and security check

```sh
export LOAD_PASSWORD="Aa1-$(openssl rand -hex 16)"   # throwaway, kept only in this shell
node scripts/loadtest.js setup && node scripts/loadtest.js run && node scripts/loadtest.js watch
node scripts/loadtest.js cleanup
node scripts/security-check.js                       # reads only
```

Results are in [docs/LOADTEST.md](docs/LOADTEST.md) and findings in [docs/SECURITY.md](docs/SECURITY.md).

## Run locally

Needs Node 24, Docker, curl and jq. Nothing here uses AWS.

```sh
npm run install:all       # root tools, both services and the Lambdas
npm test                  # unit tests for both services and the Lambdas
npm run lint
docker compose up --build # DynamoDB Local, tables and both services
scripts/local-smoke.sh    # in a second terminal: seeds the menu and runs the API checkpoint
npm run dev:frontend      # then open http://127.0.0.1:18430
docker compose down       # stop (local data is in memory and is discarded)
```

| Service | Address |
| --- | --- |
| Frontend dev server | http://127.0.0.1:18430 |
| DynamoDB Local | http://127.0.0.1:18431 |
| order-service | http://127.0.0.1:18432 |
| menu-service | http://127.0.0.1:18433 |

To load the menu on its own: `docker compose exec menu-service node scripts/seed-menu.js`.

Compose runs the services with `AUTH_MODE=local`, which takes the identity from the `x-test-user`, `x-test-email` and `x-test-groups` headers. The default mode reads the bearer token, and expects API Gateway to have verified it.

```sh
curl -H 'x-test-user: me' http://127.0.0.1:18433/api/menu
```

## Frontend

Plain HTML, CSS and ES modules in `frontend/`, with no build step. `index.html` is the student page and `staff.html` is the staff board.

- `config.json` holds `apiBase`, `wsUrl`, `pollIntervalMs` (default 15000) and the Cognito `region`, `userPoolId` and `clientId`. The deploy script fills it in.
- `config.local.json` is for local use only and is never uploaded. The dev server serves it as `config.json`. It turns on **Dev login** and polls every 3 seconds.
- On the dev server, **Dev login** picks a name and the student or staff role. The server turns that into the `x-test-*` headers. Use one browser tab for a student and another for staff.

**WebSocket cannot be tested locally.** There is no local API Gateway, so a local run only exercises the polling fallback.

## Browser checks

Install the browser once with `npx playwright install chromium`.

| Command | What it does |
| --- | --- |
| `npm run ui:evidence` | Starts the local stack, orders as a student, marks it Ready as staff, checks the banner arrives by polling, and saves screenshots to `docs/evidence/phase-a/` |
| `npm run ui:check` | Checks Cognito sign-in and the WebSocket client with both **faked in the browser**. It does not test the AWS services |

## Lambdas

One package in `lambdas/`, with a handler in `src/<name>/index.mjs` for each of `signup`, `ws-authorizer`, `ws-connect`, `ws-disconnect`, `notifier` and `summary`. They have unit tests with a mocked SDK and have not run on AWS yet. `scripts/deploy.sh` packages and deploys them.

| Variable | Used by | Default |
| --- | --- | --- |
| `ALLOWED_EMAIL_DOMAINS` | signup | `rub.edu.bt` |
| `USER_POOL_ID`, `CLIENT_ID` | ws-authorizer | required |
| `STAFF_GROUP` | ws-authorizer | `staff` |
| `CONNECTIONS_TABLE` | ws-connect, ws-disconnect, notifier | `cafe-connections` |
| `WS_ENDPOINT` | notifier | required |
| `ORDERS_TABLE`, `SUMMARIES_TABLE` | summary | `cafe-orders`, `cafe-summaries` |
| `TOPIC_ARN` | summary | required |

When one notifier message fails, later messages for the same order in that batch are returned as failed too, so a retry cannot arrive out of order.
