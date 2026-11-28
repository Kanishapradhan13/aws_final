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

## Run locally

Needs Node 24, Docker, curl and jq. Nothing here uses AWS.

```sh
npm run install:all       # install both services
npm test                  # unit tests
npm run lint
docker compose up --build # DynamoDB Local, tables and both services
scripts/local-smoke.sh    # in a second terminal: seeds the menu and runs the checkpoint
docker compose down       # stop (local data is in memory and is discarded)
```

| Service | Address |
| --- | --- |
| DynamoDB Local | http://127.0.0.1:18431 |
| order-service | http://127.0.0.1:18432 |
| menu-service | http://127.0.0.1:18433 |

To load the menu on its own: `docker compose exec menu-service node scripts/seed-menu.js`.

Compose runs the services with `AUTH_MODE=local`, which takes the identity from the `x-test-user`, `x-test-email` and `x-test-groups` headers. The default mode reads the bearer token, and expects API Gateway to have verified it.

```sh
curl -H 'x-test-user: me' http://127.0.0.1:18433/api/menu
```
