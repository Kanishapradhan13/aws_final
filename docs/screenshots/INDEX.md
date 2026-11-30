# Screenshot index

Taken on 2026-11-29. Account ids and email addresses are masked or covered. The scripts that make most images are in [tools/](tools/).

Console images (20 to 33) were taken in Chrome from read only pages. Before capture the page text was edited in the browser to replace the account id, and some pages were zoomed or enlarged so that more fits; the top bar with the account and user names is cropped off; other projects' table names in image 27 are covered; lists are filtered to cafe. No AWS setting was changed.

### A. Live site (email addresses covered)

Images 01 to 09 and 11 were retaken on 2026-11-30 in Chrome (Claude in Chrome, test accounts signed in by a team member) and show the **current** page design. The pages were scaled to 80% for most views, and email addresses were replaced in the page text with "(email hidden)" before capture. Image 10 (phone width, 2026-11-29) still shows the **old** design; for a current phone view see [this image](../evidence/phase-e-upload/20261129-151948Z-cloudfront-student-ready-by-websocket.png).

| No. | File | What it proves |
| --- | --- | --- |
| 01 | [01-site-sign-in.png](01-site-sign-in.png) | The deployed site asks for a college email and password |
| 02 | [02-site-student-menu.png](02-site-student-menu.png) | A signed-in student sees the menu with prices from the table |
| 03 | [03-site-student-cart.png](03-site-student-cart.png) | Items and total in the cart before ordering |
| 04 | [04-site-order-confirmation-pickup-code.png](04-site-order-confirmation-pickup-code.png) | An order returns a pickup code |
| 05 | [05-site-student-status-before-ready.png](05-site-student-status-before-ready.png) | The student sees the status change while the order is being prepared |
| 06 | [06-site-staff-board-new-order.png](06-site-staff-board-new-order.png) | The new order appears on the live staff board |
| 07 | [07-site-staff-status-preparing.png](07-site-staff-status-preparing.png) | Staff move the order to Preparing |
| 08 | [08-site-staff-board-ready.png](08-site-staff-board-ready.png) | Staff mark the order Ready |
| 09 | [09-site-student-ready-banner.png](09-site-student-ready-banner.png) | The green Ready banner on the student page |
| 10 | [10-site-student-mobile.png](10-site-student-mobile.png) | The student page on a phone-sized screen |
| 11 | [11-site-staff-board-empty.png](11-site-staff-board-empty.png) | The board is empty after the order is collected |

### B. AWS console (read only, redacted)

| No. | File | What it proves |
| --- | --- | --- |
| 20 | [20-console-cloudformation-stacks.png](20-console-cloudformation-stacks.png) | The cafe stacks and their status |
| 21 | [21-console-codepipeline.png](21-console-codepipeline.png) | All pipeline stages succeeded |
| 22 | [22-console-ecs-cluster-services.png](22-console-ecs-cluster-services.png) | Both ECS services, 1 of 1 tasks running |
| 22b | [22b-console-ecs-tasks.png](22b-console-ecs-tasks.png) | Running ARM64 tasks, healthy |
| 23 | [23-console-ecs-auto-scaling.png](23-console-ecs-auto-scaling.png) | Auto scaling 1 to 4 tasks, with the scale out and in from the load test |
| 24 | [24-console-alb-target-groups.png](24-console-alb-target-groups.png) | The menu target group: 1 of 1 healthy |
| 24b | [24b-console-alb-order-target-group.png](24b-console-alb-order-target-group.png) | The order target group: 1 of 1 healthy |
| 25 | [25-console-cloudfront-distribution.png](25-console-cloudfront-distribution.png) | The distribution and its two origins |
| 26 | [26-console-dynamodb-tables.png](26-console-dynamodb-tables.png) | The four tables |
| 27 | [27-console-dynamodb-orders-stream.png](27-console-dynamodb-orders-stream.png) | The stream on cafe-orders |
| 28 | [28-console-eventbridge-pipe.png](28-console-eventbridge-pipe.png) | The running pipe from the stream to the queue |
| 29 | [29-console-sqs-queues.png](29-console-sqs-queues.png) | The FIFO queue and its dead letter queue |
| 30 | [30-console-cloudwatch-dashboard.png](30-console-cloudwatch-dashboard.png) | The dashboard |
| 31 | [31-console-cloudwatch-alarms.png](31-console-cloudwatch-alarms.png) | The six cafe alarms are OK; the TargetTracking alarms belong to auto scaling |
| 32 | [32-console-api-gateway-routes.png](32-console-api-gateway-routes.png) | The one API route, with an authorizer and the load balancer integration attached |
| 33 | [33-console-api-gateway-stages.png](33-console-api-gateway-stages.png) | The HTTP API stage (throttling values are in image 57) |

### C. CloudWatch images (get-metric-widget-image), current deployment

| No. | File | What it proves |
| --- | --- | --- |
| 40 | [40-dashboard-api-requests-errors.png](40-dashboard-api-requests-errors.png) | API requests, 4xx and 5xx |
| 41 | [41-dashboard-api-latency.png](41-dashboard-api-latency.png) | API latency p50 and p95 against the 500 ms line |
| 42 | [42-dashboard-ecs-cpu.png](42-dashboard-ecs-cpu.png) | CPU of both services |
| 43 | [43-dashboard-healthy-tasks.png](43-dashboard-healthy-tasks.png) | Healthy tasks |
| 44 | [44-dashboard-notification-queue.png](44-dashboard-notification-queue.png) | Queue and dead letter queue stay empty |
| 45 | [45-dashboard-lambda.png](45-dashboard-lambda.png) | Notifier and summary invocations and errors |

### D. Load test charts, from the saved results

| No. | File | What it proves |
| --- | --- | --- |
| 46 | [46-load-test-summary.png](46-load-test-summary.png) | p95 latency (client and server), requests and errors for the three runs |
| 47 | [47-load-scaling-over-time.png](47-load-scaling-over-time.png) | Requests, latency and tasks over the scaling run: menu 1 to 4, order to 3 |
| 48 | [48-load-502-before-after.png](48-load-502-before-after.png) | No 502 responses after the keep-alive fix |

### E. CloudWatch images of the scaling run (the deployment before the rebuild)

| No. | File | What it proves |
| --- | --- | --- |
| 70 | [70-load-run-api-latency.png](70-load-run-api-latency.png) | API p95 above 500 ms until the services scaled out |
| 71 | [71-load-run-requests-errors.png](71-load-run-requests-errors.png) | Requests and 5xx per minute |
| 72 | [72-load-run-ecs-cpu.png](72-load-run-ecs-cpu.png) | CPU against the 50% scaling target |
| 73 | [73-load-run-healthy-tasks.png](73-load-run-healthy-tasks.png) | Healthy tasks rise to 4 and 3, then scale in |

### H. Live tests of the menu, the order limit and the polling fallback

Images 80 to 88 were retaken on 2026-11-30 in Chrome and show the current design. For 87 and 88 the page's `WebSocket` was replaced in that browser tab so that it could not reconnect, and the API then closed the idle socket. With the page "Checking for updates", Preparing was seen 13 seconds and the Ready banner 16 seconds after the staff actions. The five test orders were all marked Collected and the test menu item was deleted. The test results for these features are in [../evidence/phase-d3/](../evidence/EVIDENCE.md).

| No. | File | What it proves |
| --- | --- | --- |
| 80 | [80-d3-menu-item-added.png](80-d3-menu-item-added.png) | Staff added a menu item |
| 81 | [81-d3-menu-price-edited.png](81-d3-menu-price-edited.png) | Staff changed its price from Nu 33 to Nu 44 |
| 82 | [82-d3-menu-student-sees-sold-out.png](82-d3-menu-student-sees-sold-out.png) | The student sees it as sold out and cannot add it |
| 83 | [83-d3-menu-student-refused.png](83-d3-menu-student-refused.png) | The staff page refuses a student |
| 84 | [84-d3-menu-item-deleted.png](84-d3-menu-item-deleted.png) | The item is deleted and the menu is as before |
| 85 | [85-d3-limit-fourth-order-refused.png](85-d3-limit-fourth-order-refused.png) | The fourth open order is refused with a clear message |
| 86 | [86-d3-limit-accepted-after-collected.png](86-d3-limit-accepted-after-collected.png) | A new order is accepted after one is Collected |
| 87 | [87-d3-polling-status-updated.png](87-d3-polling-status-updated.png) | Preparing arrived by polling with the WebSocket broken |
| 88 | [88-d3-polling-ready-banner.png](88-d3-polling-ready-banner.png) | The Ready banner arrived by polling; the page says it is checking for updates |

### F. Command line proof

| No. | File | What it proves |
| --- | --- | --- |
| 50 | [50-cli-stack-statuses.png](50-cli-stack-statuses.png) | All cafe stacks complete |
| 51 | [51-cli-healthy-targets.png](51-cli-healthy-targets.png) | Healthy targets in two Availability Zones, services 1 of 1 |
| 52 | [52-cli-websocket-timing.png](52-cli-websocket-timing.png) | Bad tokens refused; pushes arrive in 718 to 1,677 ms |
| 53 | [53-cli-dead-letter-test.png](53-cli-dead-letter-test.png) | A poisoned message reaches the dead letter queue after 3 tries and raises the alarm |
| 54 | [54-cli-summary-result.png](54-cli-summary-result.png) | The daily summary matches an independent query |
| 55 | [55-cli-pipeline-stages.png](55-cli-pipeline-stages.png) | The latest pipeline run succeeded in every stage |
| 56 | [56-cli-alarms.png](56-cli-alarms.png) | State of the six alarms |
| 57 | [57-cli-api-routes-and-stages.png](57-cli-api-routes-and-stages.png) | API routes, authorisation and throttling |
| 58 | [58-cli-delete-and-rebuild.png](58-cli-delete-and-rebuild.png) | Rebuild from code in 1,354 s with no failed events |

### G. Architecture diagrams (PNG and SVG)

| No. | File | What it proves |
| --- | --- | --- |
| 60 | [60-architecture-original-plan.png](60-architecture-original-plan.png) ([SVG](60-architecture-original-plan.svg)) | The original plan |
| 61 | [61-architecture-as-built.png](61-architecture-as-built.png) ([SVG](61-architecture-as-built.svg)) | As built, with differences numbered and highlighted |

## Not fully shown

| Image | What is missing | Shown instead by |
| --- | --- | --- |
| 23 | Auto scaling of order-service; the scheduled actions tab | `infra/compute.yaml`, image 73 |
| 24, 24b | The registered target rows are below the visible area (the health counts are shown) | image 51 |
| 32 | The authorizer appears by its id, not the word JWT | image 57 |
| 32, 33 | The WebSocket API; the HTTP stage throttling values | image 57 |
| 32 | That no WAF web ACL is attached (absence has no console page here) | security check finding 5 |
