# Demo script: 2 minutes 30 seconds, single take

Site: `https://d2gtolk77d9qq0.cloudfront.net` · staff page: `/staff.html`. The address changes if the system is rebuilt. Passwords are typed on the day and are never written in this repository.

## Setup checklist

### The day before, or after 20:00

- [ ] **Summary email.** Check the admin inbox after 20:00 for the automatic summary. Take one screenshot of the **message text only**, with no addresses, inbox list or account name. Save it outside the repository. A scheduled 20:00 run has not been observed yet, so confirm it before saying it happens.
- [ ] Rehearse twice with a timer. Record the second rehearsal as the backup video.

### 20 minutes before

- [ ] Time is between **07:00 and 22:00** Thimphu. Outside it the servers are stopped.
- [ ] Run `aws login`, then check both services show `1 1`:
  `aws ecs describe-services --region us-east-1 --cluster cafe-cluster --services cafe-menu-service cafe-order-service --query "services[].[serviceName,desiredCount,runningCount]" --output text`
- [ ] **Delete old test orders:** `node scripts/clean-test-data.js` shows what will go; `node scripts/clean-test-data.js --yes` deletes **all** orders, connections and daily summary rows, and restarts pickup codes at A-001. This cannot be undone. The menu is kept.
- [ ] **Staff board is empty** in all three columns. "My orders" on the student page is empty.
- [ ] Both passwords work. Sign out of the student account again.

### Screen

- [ ] **Do Not Disturb** on (macOS Focus). Quit mail, chat and anything that shows pop-ups.
- [ ] Hide the bookmarks bar. Turn off password manager suggestions, so no saved addresses appear.
- [ ] Set the recording area to **leave out the top bar of the AWS console** (about the top 60 pixels of that window). It shows the account number and a user name.
- [ ] Console region **N. Virginia (us-east-1)** on every tab.
- [ ] Turn the sound up.

### Windows, in this order (one macOS desktop each; switch with Control + arrow)

| Desktop | Contents |
| --- | --- |
| 1 | The [architecture diagram](screenshots/61-architecture-as-built.png), full screen |
| 2 | Two browser windows side by side: **student** on the left, **staff** on the right, each opened by typing the address. Staff is **already signed in**; student shows the sign-in form |
| 3 | One browser window with the console tabs below |
| 4 | The summary email screenshot, full screen |

| Console tab (Command + number) | Page | Prepare |
| --- | --- | --- |
| 1 | [CloudFormation stacks](https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks?filteringText=cafe-&filteringStatus=active) | Filter `cafe-`. Zoom out until all 10 rows show |
| 2 | [CodePipeline](https://us-east-1.console.aws.amazon.com/codesuite/codepipeline/pipelines/cafe-pipeline/view?region=us-east-1) | All three stages visible and green |
| 3 | [ECS services](https://us-east-1.console.aws.amazon.com/ecs/v2/clusters/cafe-cluster/services?region=us-east-1) | **Scroll down until "Cluster overview" is off screen** (it shows an address containing the account number) |
| 4 | [ECS auto scaling](https://us-east-1.console.aws.amazon.com/ecs/v2/clusters/cafe-cluster/services/cafe-menu-service/service-auto-scaling?region=us-east-1) | Scroll to "Task count" and "Scaling activities" |
| 5 | [Explore items: cafe-orders](https://us-east-1.console.aws.amazon.com/dynamodbv2/home?region=us-east-1#item-explorer?table=cafe-orders) | Close the table list on the left, which shows other projects' tables |
| 6 | [Dashboard cafe-dashboard](https://us-east-1.console.aws.amazon.com/cloudwatch/home?region=us-east-1#dashboards/dashboard/cafe-dashboard) | Range 3 hours. Alarms and "Notification queue" visible |

- [ ] Click through desktops and tabs once, then go back to desktop 1 and console tab 1.

## Script

Say the lines as written. They total about 190 words, which leaves time to pause while pages react.

### 0:00 to 0:10: architecture

| | |
| --- | --- |
| **Say** | "A campus cafe ordering system on AWS. Two small containers take orders, and one database write updates everyone live." |
| **Click** | Nothing. At 0:09 press Control + right arrow |
| **Expect** | The diagram, then the two app windows |
| **Fallback** | If the image is not open, start on desktop 2 and say the same line |

### 0:10 to 0:35: student orders

| | |
| --- | --- |
| **Say** | "A student signs in with their email." (type) "They add two dishes." (click) "Prices come from the server, not the browser." (place order) "And here is the pickup code." |
| **Click** | Student window: email, password, **Sign in** → **Add** on *Ema Datshi with Rice* → **Add** on *Kewa Datshi with Rice* → **View cart** → **Place order** |
| **Expect** | Two items, Nu 155. A boxed ticket with **A-001** and "Placed. We'll start on it soon." |
| **Fallback** | Sign-in fails: retype once, then switch to the backup video. "The menu did not load": **Try again**. Any other order code is fine; read the one shown |

### 0:35 to 1:00: staff and the Ready banner

| | |
| --- | --- |
| **Say** | "Staff already see it, without refreshing." (click) "They start preparing it." (click) "Now it's ready." (pause) "The student is told straight away, with a sound." |
| **Click** | Staff window: **Start preparing** → wait one second → **Mark ready**. Do **not** press Mark collected |
| **Expect** | Within about 2 seconds the student sees a green banner, "Ready for pickup. Show code A-001 at the counter.", and hears two beeps |
| **Fallback** | No banner after 3 seconds: "If the live connection drops, the page checks every fifteen seconds", and keep talking until it appears. No sound: say nothing about it. Card missing on the staff board: reload the staff window once |

### 1:00 to 2:00: console tour

Press Control + right arrow, then use Command + 1 to 6.

| Time | Say | Click | Expect | Fallback |
| --- | --- | --- | --- | --- |
| 1:00 | "Everything is code. Nine stacks build the system, and a tenth holds the cost budgets." | Command+1 | Ten `cafe-` stacks, all complete | Show [image 20](screenshots/20-console-cloudformation-stacks.png) |
| 1:10 | "A push to GitHub runs the tests, builds the images and deploys them. All stages passed." | Command+2 | Source, Build, Deploy green | [image 21](screenshots/21-console-codepipeline.png) |
| 1:20 | "Two services run on Fargate, one task each." | Command+3 | Both services, 1/1 tasks running | [image 22](screenshots/22-console-ecs-cluster-services.png) |
| 1:28 | "They scale to four. Here is menu scaling up in our load test." | Command+4 | Range 1 to 4, scaling activities | If the load test rows (up to 4 tasks, 29 November) are no longer on the first page, show [image 23](screenshots/23-console-ecs-auto-scaling.png) |
| 1:36 | "This is the order we just placed, in DynamoDB." | Command+5 → **Run** → point at the row with pickup code A-001 | One item, status Ready | No row: press **Run** again. Else point at the staff card and say "this is the same record" |
| 1:48 | "Six alarms are green. Failed notifications would wait in a dead letter queue. It's empty." | Command+6 → point at Alarms, then the Notification queue graph | Alarms OK, queue lines at zero | Refresh once; else [image 30](screenshots/30-console-cloudwatch-dashboard.png). If an alarm is red, say "one alarm is on, which is its job" and move on |

If any page asks you to sign in, do not type anything on camera: use the linked images for the rest of the tour.

### 2:00 to 2:15: the summary email

| | |
| --- | --- |
| **Say** | "At eight each evening, a function adds up the day's orders and emails the manager: orders, money collected, and top dishes." |
| **Click** | Control + right arrow |
| **Expect** | Your cropped screenshot of the email text |
| **Fallback** | No screenshot, or the 20:00 run is unconfirmed: show the message text in [image 54](screenshots/54-cli-summary-result.png) and say "This is the summary it sends, from a test run." |

### 2:15 to 2:30: close

| | |
| --- | --- |
| **Say** | "Nine stacks. We deleted it all and rebuilt it from code in about twenty-two minutes. It costs about one dollar a day. Thank you." |
| **Click** | Control + left arrow three times, back to the diagram |
| **Expect** | The diagram on screen as you finish |
| **Fallback** | Running late: say only the last two sentences |

**Behind the numbers, if asked:** the rebuild took 22 minutes 34 seconds ([evidence](evidence/phase-d2a/20261129-001135Z-rebuild-deploy-all.txt)); teardown took 39 minutes. The cost is an estimate: about $1.10 a day idle and $1.30 on a normal day ([COST.md](COST.md)). The scaling shown was under 500 test users; 100 realistic users needed only one task ([LOADTEST.md](LOADTEST.md)).

## Pages to keep off screen

| Never show | Why |
| --- | --- |
| IAM users, security credentials, access keys | Identities and secrets |
| Billing, Cost Explorer, Budgets | Account-wide money details |
| The console account menu and top bar | Account number and user names |
| Cognito users | Email addresses |
| SNS topics and subscriptions, the email inbox | Email addresses |
| Parameter Store, Lambda environment variables, `config.json` | Configuration and ids |
| ECS "Cluster overview", resource detail pages with ARNs | Account number |
| Unfiltered resource lists | Other projects share the account |
| A terminal with `aws login` or password commands | Credentials |

The test accounts `cafe.student@example.com` and `cafe.staff@example.com` are made-up addresses. They appear in the app's header, staff cards and the DynamoDB row.

## Deliberately left out

Sign-up and the college email check, menu editing, the three-order limit, the polling fallback, the dead letter test, security controls, the load test, the teardown itself, code walkthrough and the other documents. They are covered in [TECHNICAL.md](TECHNICAL.md), [REQUIREMENTS.md](REQUIREMENTS.md) and the [screenshots](screenshots/INDEX.md). Photo upload is built but not part of this script. Not built: X-Ray tracing.

## After the recording

- [ ] Staff window: **Mark collected**, so the board is empty.
- [ ] Watch the recording once for account numbers, names or pop-ups before sharing it.
- [ ] To stop costs after the presentation, see [COST.md](COST.md).
