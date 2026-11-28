# Load test

Run on 2026-11-29 (Thimphu) against the deployed site through CloudFront with `scripts/loadtest.js`, from one laptop in Bhutan. Raw results are in `docs/evidence/phase-d1/`.

## Target and outcome

The Phase D checkpoint is: **100 concurrent users show ECS scaling from 1 to 4 tasks, and 95% of requests are under 500 ms.** It is **not fully met**.

| Part of the target | Outcome |
| --- | --- |
| p95 under 500 ms with 100 users | **Met on the server** (21 ms at API Gateway). **Not met as measured from Bhutan** (856 ms): a request refused with 401, with no app work, already had a p95 of 691 ms from there |
| Scaling from 1 to 4 tasks with 100 users | **Not met.** 100 realistic users peaked at 19% CPU, so one task each was enough |
| Scaling from 1 to 4 tasks at all | Shown for `menu-service` under much heavier load. `order-service` reached 3 |

## The three runs

All used the designed policy: target tracking at 50% average CPU, 1 to 4 tasks.

| | 1. Realistic | 2. Stress | 3. Scaling |
| --- | --- | --- | --- |
| Virtual users | 100 | 200 | 500 (25 accounts) |
| Think time | 3 to 7 s | 0 to 0.2 s | 0 to 0.3 s |
| Flow | sign in, menu, order, status; staff move orders | same, few orders | menu and status only |
| Length | 5 min | 12 min | 14 min |
| API throttle (rate/burst) | 50/100 (normal) | 1000/2000 | 1000/2000 |
| Requests | 7,252 | 155,837 | 296,012 |
| 429 throttled | 0 | 0 | 0 |
| Errors seen by the client | 0 (0%) | 2,561 (1.64%): 4 5xx, 2,557 network | 235 (0.079%): 102 5xx, 133 network |
| 409 (repeated staff step) | 0 | 12 | 0 |
| Client p50 / p95 (ms) | 313 / 856 | 717 / 1643 | 1089 / 2362 |
| API Gateway p95 (ms) | 21 | 106 | 530 |
| Peak CPU, one-minute average (menu / order) | 10% / 18% | 95% / 79% | 98% / 82% |
| Most tasks (menu / order) | 1 / 1 | 2 / 2 | **4** / 3 |

## Run 3 timeline (local time, UTC+6)

| Time | Event |
| --- | --- |
| 04:37 | Load starts; `menu-service` CPU reaches 98% within a minute |
| 04:38 | `cafe-api-5xx` alarm (until 04:50) |
| 04:41 | `cafe-api-latency-p95` alarm (until 04:46) |
| 04:43 | Both services scale to 2 |
| 04:45 | `order-service` to 3 |
| 04:46 | `menu-service` to 4 (healthy about a minute later) |
| 04:51 | Load ends |
| 05:07 to 05:14 | Scale in, one step at a time, back to 1 task each |

| | Before 4 menu tasks (04:38 to 04:47) | With 4 menu tasks (04:47 to 04:51) |
| --- | --- | --- |
| API Gateway p95 | 615 ms | 12 ms |
| 5xx responses | 91 | 2 |

## Throttling

The normal limit (50 requests a second, burst 100) did not affect the realistic run, which peaked near 27 a second, and produced no 429s. Runs 2 and 3 needed several hundred a second, which that limit would have rejected, so it was raised for those runs only and restored automatically afterwards (verified: 50/100). The throttle itself was shown to return 429 by the layer 2 smoke test.

## What limited the results

- **The load generator.** Run 2 stalled near 230 requests a second while AWS answered in milliseconds. Large order history responses over one connection from Bhutan are the likely reason. Run 3 used tiny responses and reached about 390 a second.
- **Network errors in run 2** (2,557) were seen only by the client: AWS recorded 4 5xx in that run and no unhealthy tasks.
- **Scaling delay.** Target tracking waits for 3 minutes above target, and CPU dips restart the count. The first scale out took about 6 minutes in runs 2 and 3, so reaching 4 tasks takes about 10 minutes, longer than a 5 minute test.

## Findings to act on

1. **502 responses under overload** (102 of them, plus one 504, from the load balancer) while `menu-service` was near full CPU. One likely contributor, not yet verified: Node closes idle connections after 5 s by default, shorter than the load balancer's 60 s. Setting the server's keep-alive timeout above 60 s is the usual fix.
2. `GET /api/menu` scans the table on every request. A few seconds of in-memory caching would cut CPU and DynamoDB reads.
3. `GET /api/orders/mine` returns a student's whole history, so it gets slower and larger over time. Limit it to recent orders.
4. For quicker scale out, add a step scaling policy or a lower target.
