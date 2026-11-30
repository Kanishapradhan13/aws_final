# Simulation notes

"Send Request" and the Analyze tab in the hosted [Cloud Architecture Lab](https://main.d35uam9e2t7o65.amplifyapp.com/) (v1.0.0), run on the three diagrams on 2026-11-30. Causes were read from the simulator's [source](https://github.com/norbutlepcha25/aws-resilience-simulator). AWS facts come from [INVENTORY.md](INVENTORY.md).

| Group | Meaning |
| --- | --- |
| **A** | Our JSON was wrong or incomplete. Fixed |
| **B** | The simulator's model differs from real AWS. Not "fixed" by drawing something untrue |
| **C** | Caused by the hidden CIDR entries |

## Result

| Diagram | Run | Before | After (all four checkbox states) | Configuration Validity | Architecture Risks |
| --- | --- | --- | --- | --- | --- |
| `runtime.json` | `GET /api/menu` from Students and staff, 10 req/s | Behavior not modeled | **HTTP 200**, 14 steps | 20 → **8** (all group B) | 9 → 9 |
| `security.json` | the same, from Browser | Behavior not modeled | **HTTP 200**, 16 steps | 7 → **0** | 4 → 4 |
| `delivery.json` | `git push` from the developer laptop | Pipeline FAILED | **Pipeline SUCCEEDED**, 20 steps | 17 → **0** | 12 → 5 |

The four states are "Assume route tables" and "Assume gateways", each on and off. After the fixes, runs succeed with **both off**, because the real internet gateway and route table are now drawn.

The runtime path is: Students and staff → CloudFront → HTTP API → VPC Link → internal ALB → menu-service → route through `cafe-igw` → `cafe-menu`. It is shown in [after-runtime-run.jpg](simulation/after-runtime-run.jpg).

The orange ring on a node during playback only marks the current step. No node was ever flagged as stray.

## Errors seen before any change

### Send Request

| Diagram | Exactly as shown | Checkbox states | Group | Screenshot |
| --- | --- | --- | --- | --- |
| runtime | Step 2 "Invalid connection": "Behavior not modeled: this service pair has no verified connection contract." (browser → Cognito). Result "Behavior not modeled". The line turned red | Same in all four | A | [1](simulation/before-runtime-routetables-on.jpg), [2](simulation/before-runtime-routetables-off.jpg), [3](simulation/before-runtime-gateways-only.jpg), [4](simulation/before-runtime-both-on.jpg) |
| security | The same message, Browser → Cognito | Same in all four | A | [run](simulation/before-security-run.jpg) |
| delivery | Step 5 "Pipeline structure": "The pipeline has 1 stage(s). A pipeline needs between 2 and 50 stages." Result "Pipeline FAILED" | Same in all four | A | [run](simulation/before-delivery-run.jpg) |
| security, after the first fixes | "Invalid connection" at `cafe-igw` → ECR, the same "no verified connection contract" message | Same in all four | A | [run](simulation/during-security-igw-ecr.jpg) |

### Analyze tab, before

Single Points of Failure and Bottlenecks were empty. The Security tab warned about the missing WAF. Screenshots: [runtime](simulation/before-runtime-analyze.jpg), [security](simulation/before-security-analyze.jpg), [delivery](simulation/before-delivery-analyze.jpg).

| Finding (Configuration Validity) | Where | Group | Now |
| --- | --- | --- | --- |
| CRITICAL: `cafe-vpc` and "CIDR pin for cafe-public-a / -b" have overlapping address ranges | all three, 2 each | **C** | Gone |
| CRITICAL: "sits in a public subnet, but no attached Internet Gateway exists in the VPC" | runtime, delivery | A | Gone: `cafe-igw` added |
| MEDIUM: "... has no IAM role attached" | runtime (6), security (1) | A | Roles added; see the 8 findings below |
| HIGH: "S3 is invalid. Choose HTTPS, HTTP, Object access" | all three | A | Gone: the short label "S3" was ours |
| HIGH: "WSS is invalid" | runtime, security | A (B: no WebSocket protocol) | Gone: `HTTPS`, with a "WSS" tag |
| HIGH: "This source/destination interaction is not supported" (SNS → admin email) | runtime | A | Gone: drawn as a subscription |
| HIGH: "dependency-call execution is not modeled" (DynamoDB → KMS) | security | A | Gone: drawn as a management line |
| HIGH: "CI/CD relationships use HTTPS or the Event teaching label" | delivery | A | Gone |
| MEDIUM: "is labeled Event / HTTPS / Message, but ... is modeled as accepting ..." | runtime, delivery | B | Gone: those lines are marked as configuration or event lines, not request traffic |

## What was changed

All values are the live ones unless the row says otherwise.

| Change | Files | Why |
| --- | --- | --- |
| Lines that are real but not part of the forwarded request are marked **dependency** (drawn dashed): Cognito sign-in and token check, photo upload, SSM and ECR, the DynamoDB stream, connection-time Lambdas, the tasks' other AWS calls | all | The simulator fails the whole request if **any** request line leaving a node is one it does not model |
| `cafe-igw` and `cafe-public-rt` added, with the real routes (`10.0.0.0/16` local, `0.0.0.0/0` to `cafe-igw`); both subnets associated | runtime, security (gateway only in delivery) | Needed to reach DynamoDB from a task; true in AWS |
| IAM roles on compute nodes, with the live roles' DynamoDB, S3, SQS and SNS actions and trust policy | runtime, security | The run checks IAM: without a role the menu task is refused |
| Resources named by plain names (`cafe-menu`), not ARNs | runtime, security | Keeps ARNs and the account id out of the files |
| ECS settings: Fargate, `awsvpc`, 1 desired, 1 running | all | Live values |
| Security group rules: ALB accepts port 80 from the VPC Link group, tasks accept 3000 from the ALB group; ports on the lines | security | True in AWS. See B5 for the way they are written |
| Request path numbered 1 to 7 | security | The simulator picks the next hop by number |
| Both ALB branches numbered **5**, both database calls **6** | runtime | The load balancer routes by path. With equal numbers the simulator takes menu-service, which is right for `GET /api/menu` |
| Saved request is `GET /api/menu`; the browser node is renamed "Students and staff" | runtime, security | The student's scenario |
| Edge actions (`dynamodb:PutItem`, `Query`, `UpdateItem`, `DeleteItem`) | runtime | So each call is checked against the right permission |
| Queue settings: FIFO, 180 s visibility, 4 and 14 day retention, DLQ after 3 receives; notifier timeout 30 s | runtime | Live values |
| The three "Pipeline: Source / Build / Deploy" boxes are now **one** `cafe-pipeline` node holding the real stages and actions | delivery | AWS has one pipeline; this is also more faithful than before |
| CodeBuild privileged mode, size and buildspec; GitHub branch and connection status | delivery | Live values |
| One hidden CIDR entry in place of two | all | Group C |

## Group C: the hidden CIDR entries

The simulator never keeps a typed subnet CIDR: it splits the range of the subnet's VPC into equal blocks. Two options show real values without the overlap:

- **Used now:** one hidden entry, `cidr-pin`, holding `10.0.0.0/23` (exactly the two real subnets). The visible VPC box has **no CIDR field**, so there is nothing to overlap. The gateway and route table point at the same entry so that routing works.
- On screen: subnets show **`10.0.0.0/24` and `10.0.1.0/24`, 251 usable**. The VPC shows `cafe-vpc 10.0.0.0/16` as part of its name.
- **The hidden entry could not be removed.** Without it the boxes show `10.0.0.0/17` and `10.0.128.0/17`, which is false. The only other way to get `/24`s is about 127 invented subnets.
- The entry is not an AWS resource. A route or trace message may name it "cafe-vpc subnet range (hidden entry)".

## Live-update path and daily summary

The simulator runs one request from one start node, so each part was tested from a temporary copy of `runtime.json` with a different start node (copies deleted afterwards).

| Start | Request | Result | Group | Screenshot |
| --- | --- | --- | --- | --- |
| Students and staff | `POST /api/orders` | HTTP 200, but it goes to **menu-service**, which is wrong: see B1 | B | none |
| order-service | `POST /api/orders` | **200.** Reads `cafe-menu`, updates the counter, writes `cafe-orders` | works | [order](simulation/path-order-from-order-service.jpg) |
| EventBridge Pipes | stream to queue | "Behavior not modeled for pipes" | B2 | [pipes](simulation/path-stream-from-pipes.jpg) |
| SQS queue | send | HTTP 400 "FIFO behavior is not supported yet." | B3 | [queue](simulation/path-queue-from-sqs.jpg) |
| cafe-notifier | push | **200.** Looks up connections, WebSocket API, open page | works | [notify](simulation/path-notify-from-notifier.jpg) |
| EventBridge Scheduler | 20:00 run | "Behavior not modeled for eventbridge_scheduler" | B2 | [scheduler](simulation/path-summary-from-scheduler.jpg) |
| cafe-summary | summary | **200.** Queries orders, writes the summary, publishes to SNS (email delivery is not simulated) | works | [summary](simulation/path-summary-from-lambda.jpg) |

So the live-update path cannot run in one piece: **Pipes and the FIFO queue are the gap.** The numbered line 7 to 11 shows it, but the simulator does not execute it.

## Remaining simulator warnings that are not our fault

| # | Limit or warning | Why it stays |
| --- | --- | --- |
| 1 | No load balancer path rules. Any request from the browser goes to menu-service, including `POST /api/orders`, and still reports 200 | Renumbering would only move the error to `GET /api/menu`. To show an order, start at order-service |
| 2 | EventBridge Pipes and EventBridge Scheduler cannot be executed | Not modeled. Swapping in another service would be untrue |
| 3 | FIFO queues cannot be executed | Our queue **is** FIFO; marking it standard would be untrue |
| 4 | 8 HIGH findings in runtime: roles "denied `dynamodb:GetItem`" on `cafe-orders`, `cafe-summaries`, `cafe-connections`, and "`s3:GetObject`" on the photo bucket (menu, order ×2, summary ×2, notifier, connect, disconnect) | The validator tests one fixed read action for every call, ignoring the action on the line. The live roles correctly do not grant it. [Screenshot](simulation/after-runtime-analyze.jpg) |
| 5 | Security groups are compared by protocol **name**, and inbound rules are checked on the VPC Link | The two inbound rules are written as `HTTP` where AWS says TCP. `cafe-vpclink-sg` is left without rules: AWS gives it no inbound rule, and entering that would block API Gateway |
| 6 | Typed subnet CIDRs are overwritten | See group C |
| 7 | No WebSocket protocol; DynamoDB steps are labelled "SQL" and "committed transaction" | Wording in the simulator |
| 8 | CI/CD service roles show "Not evaluated" and the step passes | We did not model those roles, so the pipeline run **does not prove their permissions** |
| 9 | The monthly cost in the top bar | The simulator's model; ours is in [COST.md](../COST.md) |

## True findings that remain

These are correct statements about our design, so they were left:

- No AWS WAF on CloudFront or the load balancer.
- HTTP inside the VPC (VPC Link to ALB to tasks).
- One task per service.
- Several components depend on one resource ("dependency concentration"). Delivery is rated "Fragile" and the other two "Moderate".

Screenshots after the fixes: [runtime](simulation/after-runtime-analyze.jpg), [security](simulation/after-security-analyze.jpg), [delivery](simulation/after-delivery-analyze.jpg); runs: [security](simulation/after-security-run.jpg), [delivery](simulation/after-delivery-run.jpg).

## Where the files simplify AWS

- Role policies carry the data actions only; log and `execute-api` permissions are left out. The security file gives the menu role its DynamoDB actions only.
- One table node stands for a table **and its indexes**, so a `Query` that AWS allows only on an index is written against the table name.
- In the security file one node stands for all four tables and is named `cafe-menu` for the permission check.
- A successful run shows that the drawn routes, roles and rules are consistent. It is **not** a test of the live system; those tests are in [../evidence/](../evidence/EVIDENCE.md).
- Some before and after screenshots show earlier label positions than the final PNGs.
