# Demo script (about 4 minutes 45 seconds)

Site: `https://d2gtolk77d9qq0.cloudfront.net` (check it: the address changes after a rebuild). Passwords are typed on the day and never written down in this repository.

## Pre-demo checklist

Do this **30 minutes before**, and the first two again 5 minutes before.

| # | Check | How |
| --- | --- | --- |
| 1 | The time is between **07:00 and 22:00** Thimphu. Outside it the tasks are scheduled to 0 and the site cannot take orders | clock |
| 2 | AWS sign-in is fresh (sessions expire) and both services show `1 1` | `aws login`, then `aws ecs describe-services --region us-east-1 --cluster cafe-cluster --services cafe-menu-service cafe-order-service --query "services[].[serviceName,desiredCount,runningCount]" --output text` |
| 3 | The student and staff test users exist and you can sign in with both | sign in on the site. If they are missing: set `STUDENT_EMAIL`, `STUDENT_PASSWORD`, `STAFF_EMAIL`, `STAFF_PASSWORD` (typed with `read -rs`) and run `scripts/create-test-users.sh` |
| 4 | The menu shows 9 items | student page. If empty: `AWS_REGION=us-east-1 node services/menu/scripts/seed-menu.js` |
| 5 | The **staff board is empty** | move any open orders to Collected with the buttons |
| 6 | The student account has no open orders (3 is the limit) | student page, "My orders" |
| 7 | All 6 alarms are OK | CloudWatch, Alarms, search `cafe-` |
| 8 | Two browser windows side by side: student (narrow) and staff (wide). Use two profiles or one private window, so both stay signed in | |
| 9 | **Click once on the student page** and turn the volume up: browsers allow sound only after a tap | |
| 10 | Both pages show the live indicator, not "Checking for updates" | top bar |
| 11 | Console tabs open, region N. Virginia, filtered to `cafe`: CodePipeline, ECS cluster, EventBridge Pipes, SQS, CloudWatch dashboard | |
| 12 | Backup ready: the [screenshots](screenshots/INDEX.md) open, and a screen recording of a rehearsal | |

Do not push to `main` during the demo: a push redeploys both services.

## Script

| Time | Do | Say | Expected |
| --- | --- | --- | --- |
| 0:00 (30 s) | Show the [as-built diagram](screenshots/61-architecture-as-built.png) | "Students order ahead, staff move orders along, and the student is told the moment food is ready. Requests go through CloudFront, API Gateway and a private load balancer to two containers. One database write drives all the live updates." | |
| 0:30 (30 s) | Sign in as the student (narrow window) and as staff (`/staff.html`) | "Sign-in is Cognito. Only college addresses can sign themselves up. Staff are a Cognito group." | Menu on the left, empty board on the right, both live |
| 1:00 (40 s) | Add two items, **Place order** | "The browser sends only item ids and quantities. Prices come from the menu table." | A large pickup code `A-0NN` within about 2 s; the card appears under Placed on the staff board by itself |
| 1:40 (50 s) | Staff: **Start preparing**, pause, **Mark ready** | "That order was written once. DynamoDB Streams, EventBridge Pipes and a FIFO queue carry the change to a Lambda that pushes it over a WebSocket." | Student status changes, then a **green banner and two beeps** in under 2 s (measured 1.3 s) |
| 2:30 (10 s) | Staff: **Mark collected** | "Status can only move forward one step; the database enforces it." | Card leaves the board, banner clears |
| 2:40 (20 s) | In a terminal: `curl -i https://d2gtolk77d9qq0.cloudfront.net/api/menu` | "Without a token nothing answers. A student token on a staff route gets 403." | `401 {"message":"Unauthorized"}` |
| 3:00 (20 s) | CodePipeline page | "Every push to main is linted, tested with 187 tests, built for ARM and rolled out." | All stages succeeded |
| 3:20 (20 s) | ECS cluster, then a service's auto scaling tab | "Smallest Fargate size, one task each, up to four at 50% CPU, off at night." | 2 services, 1 task each |
| 3:40 (20 s) | Pipes, then SQS | "If notification fails three times the message lands in a dead letter queue and an alarm emails us. Orders keep working meanwhile." | Pipe running, both queues at 0 |
| 4:00 (20 s) | CloudWatch dashboard | "Six alarms, one dashboard, an audit trail." | All alarms OK |
| 4:20 (25 s) | Closing, with the diagram | "Everything is code: we deleted it all and rebuilt it in 22 and a half minutes. It costs about 1.30 dollars a day. Under load the menu service scaled from one to four tasks. Honest limits: 100 realistic users never needed to scale, latency from Bhutan is above 500 ms, and the 3 order limit is not strict across tasks." | |
| 4:45 | Questions | | |

**Optional, only if asked** (not in the timing): the daily summary. `scripts/deploy.sh layer4` runs it now and emails the admin address; say that it normally runs by itself at 8 pm. Self sign-up: needs a real `@rub.edu.bt` inbox for the code; it has not been run end to end on the deployed site, so rehearse it first or only show that a gmail address is refused.

## Fallbacks

| Problem | What to do | What to say |
| --- | --- | --- |
| Page shows "Checking for updates" (no WebSocket) | Carry on: it polls every 15 seconds. Reload once | "If the socket drops, the page falls back to polling." |
| No sound | Click the student page once and repeat with a new order; the banner is the main signal | "Browsers block sound until the user taps." |
| "You already have 3 open orders" | Move orders to Collected on the staff board | "That is the limit working." |
| Sign-in fails | Use the second profile already signed in; check the password was typed correctly. Reset with `scripts/create-test-users.sh` | |
| Site loads but the menu or orders fail (503) | Check the tasks (checklist 2). If it is night time, start them: `aws application-autoscaling register-scalable-target --region us-east-1 --service-namespace ecs --scalable-dimension ecs:service:DesiredCount --resource-id service/cafe-cluster/cafe-menu-service --min-capacity 1 --max-capacity 4` (and the same for `cafe-order-service`). Allow 3 minutes | "The night stop saves money." |
| "Too many requests" | Wait a few seconds | "API throttling, 50 requests a second." |
| AWS console asks to sign in or is slow | Show the console screenshots or the CloudWatch images in the screenshot folder | |
| No network or the site is gone | Play the rehearsal recording, then walk through screenshots 01 to 11 | Say plainly that it is a recording |

## After the demo

Move any open order to Collected. To stop costs, see [COST.md](COST.md) or run `scripts/teardown.sh`, then check with `node scripts/check-leftovers.js`.
