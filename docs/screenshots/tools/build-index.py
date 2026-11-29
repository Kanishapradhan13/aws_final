"""Write screenshots/INDEX.md and the screenshot list in TECHNICAL.md from one table.

    python3 docs/screenshots/tools/build-index.py
"""
import pathlib
import re

SHOTS = pathlib.Path(__file__).resolve().parent.parent
TECHNICAL = SHOTS.parent / 'TECHNICAL.md'

CONSOLE_WHY = 'Claude in Chrome was not connected to the session'
SITE_WHY = 'the test user passwords were not set in the environment'

# (group title, why a missing one is missing, [(file name without extension, what it proves)])
GROUPS = [
    ('A. Live site (Playwright, 1440x900; email addresses covered)', SITE_WHY, [
        ('01-site-sign-in', 'The deployed site asks for a college email and password'),
        ('02-site-student-menu', 'A signed-in student sees the menu with prices from the table'),
        ('03-site-student-cart', 'Items and total in the cart before ordering'),
        ('04-site-order-confirmation-pickup-code', 'An order returns a pickup code'),
        ('05-site-student-status-before-ready', 'The student sees the status change while the order is being prepared'),
        ('06-site-staff-board-new-order', 'The new order appears on the live staff board'),
        ('07-site-staff-status-preparing', 'Staff move the order to Preparing'),
        ('08-site-staff-board-ready', 'Staff mark the order Ready'),
        ('09-site-student-ready-banner', 'The green Ready banner on the student page'),
        ('10-site-student-mobile', 'The student page on a phone-sized screen'),
        ('11-site-staff-board-empty', 'The board is empty after the order is collected'),
    ]),
    ('B. AWS console (read only, redacted)', CONSOLE_WHY, [
        ('20-console-cloudformation-stacks', 'The cafe stacks and their status'),
        ('21-console-codepipeline', 'All pipeline stages succeeded'),
        ('22-console-ecs-cluster-services', 'Both ECS services, 1 of 1 tasks running'),
        ('22b-console-ecs-tasks', 'Running ARM64 tasks, healthy'),
        ('23-console-ecs-auto-scaling', 'Auto scaling 1 to 4 tasks, with the scale out and in from the load test'),
        ('24-console-alb-target-groups', 'The menu target group: 1 of 1 healthy'),
        ('24b-console-alb-order-target-group', 'The order target group: 1 of 1 healthy'),
        ('25-console-cloudfront-distribution', 'The distribution and its two origins'),
        ('26-console-dynamodb-tables', 'The four tables'),
        ('27-console-dynamodb-orders-stream', 'The stream on cafe-orders'),
        ('28-console-eventbridge-pipe', 'The running pipe from the stream to the queue'),
        ('29-console-sqs-queues', 'The FIFO queue and its dead letter queue'),
        ('30-console-cloudwatch-dashboard', 'The dashboard'),
        ('31-console-cloudwatch-alarms', 'The six cafe alarms are OK; the TargetTracking alarms belong to auto scaling'),
        ('32-console-api-gateway-routes', 'The one API route, with an authorizer and the load balancer integration attached'),
        ('33-console-api-gateway-stages', 'The HTTP API stage (throttling values are in image 57)'),
    ]),
    ('C. CloudWatch images (get-metric-widget-image), current deployment', 'not exported', [
        ('40-dashboard-api-requests-errors', 'API requests, 4xx and 5xx'),
        ('41-dashboard-api-latency', 'API latency p50 and p95 against the 500 ms line'),
        ('42-dashboard-ecs-cpu', 'CPU of both services'),
        ('43-dashboard-healthy-tasks', 'Healthy tasks'),
        ('44-dashboard-notification-queue', 'Queue and dead letter queue stay empty'),
        ('45-dashboard-lambda', 'Notifier and summary invocations and errors'),
    ]),
    ('D. Load test charts, from the saved results', 'not generated', [
        ('46-load-test-summary', 'p95 latency (client and server), requests and errors for the three runs'),
        ('47-load-scaling-over-time', 'Requests, latency and tasks over the scaling run: menu 1 to 4, order to 3'),
        ('48-load-502-before-after', 'No 502 responses after the keep-alive fix'),
    ]),
    ('E. CloudWatch images of the scaling run (the deployment before the rebuild)', 'not exported', [
        ('70-load-run-api-latency', 'API p95 above 500 ms until the services scaled out'),
        ('71-load-run-requests-errors', 'Requests and 5xx per minute'),
        ('72-load-run-ecs-cpu', 'CPU against the 50% scaling target'),
        ('73-load-run-healthy-tasks', 'Healthy tasks rise to 4 and 3, then scale in'),
    ]),
    ('H. Live tests of the menu, the order limit and the polling fallback', 'not taken', [
        ('80-d3-menu-item-added', 'Staff added a menu item'),
        ('81-d3-menu-price-edited', 'Staff changed its price from Nu 33 to Nu 44'),
        ('82-d3-menu-student-sees-sold-out', 'The student sees it as sold out and cannot add it'),
        ('83-d3-menu-student-refused', 'The staff page refuses a student'),
        ('84-d3-menu-item-deleted', 'The item is deleted and the menu is as before'),
        ('85-d3-limit-fourth-order-refused', 'The fourth open order is refused with a clear message'),
        ('86-d3-limit-accepted-after-collected', 'A new order is accepted after one is Collected'),
        ('87-d3-polling-status-updated', 'Preparing arrived by polling with the WebSocket broken (the indicator is above the visible area)'),
        ('88-d3-polling-ready-banner', 'The Ready banner arrived by polling; the page says it is checking for updates'),
    ]),
    ('F. Command line proof', 'not generated', [
        ('50-cli-stack-statuses', 'All cafe stacks complete'),
        ('51-cli-healthy-targets', 'Healthy targets in two Availability Zones, services 1 of 1'),
        ('52-cli-websocket-timing', 'Bad tokens refused; pushes arrive in 718 to 1,677 ms'),
        ('53-cli-dead-letter-test', 'A poisoned message reaches the dead letter queue after 3 tries and raises the alarm'),
        ('54-cli-summary-result', 'The daily summary matches an independent query'),
        ('55-cli-pipeline-stages', 'The latest pipeline run succeeded in every stage'),
        ('56-cli-alarms', 'State of the six alarms'),
        ('57-cli-api-routes-and-stages', 'API routes, authorisation and throttling'),
        ('58-cli-delete-and-rebuild', 'Rebuild from code in 1,354 s with no failed events'),
    ]),
    ('G. Architecture diagrams (PNG and SVG)', 'not generated', [
        ('60-architecture-original-plan', 'The original plan'),
        ('61-architecture-as-built', 'As built, with differences numbered and highlighted'),
    ]),
]


def tables(prefix):
    """Markdown for every group, with links starting at prefix, and the files not taken."""
    out, missing = [], []
    for title, why, rows in GROUPS:
        here = []
        for name, proves in rows:
            if (SHOTS / f'{name}.png').exists():
                links = f'[{name}.png]({prefix}{name}.png)'
                if (SHOTS / f'{name}.svg').exists():
                    links += f' ([SVG]({prefix}{name}.svg))'
                here.append(f'| {name.split("-")[0]} | {links} | {proves} |')
            else:
                missing.append(f'| {name[:2]} | {proves} | {why} |')
        if here:
            out += [f'### {title}', '', '| No. | File | What it proves |', '| --- | --- | --- |', *here, '']
    listed = {name for _, _, rows in GROUPS for name, _ in rows}
    extra = sorted(p.stem for p in SHOTS.glob('*.png') if p.stem not in listed)
    if extra:
        raise SystemExit(f'images not in the table: {extra}')
    return out, missing


body, missing = tables('')
index = ['# Screenshot index', '',
         'Taken on 2026-11-29. Account ids and email addresses are masked or covered. '
         'The scripts that make most images are in [tools/](tools/).', '',
         'Console images (20 to 33) were taken in Chrome from read only pages. Before capture the page text was edited '
         'in the browser to replace the account id, and some pages were zoomed or enlarged so that more fits; the top bar '
         'with the account and user names is cropped off; other projects\' table names in image 27 are covered; lists are '
         'filtered to cafe. No AWS setting was changed.', '', *body,
         '## Not fully shown', '',
         '| Image | What is missing | Shown instead by |', '| --- | --- | --- |',
         '| 23 | Auto scaling of order-service; the scheduled actions tab | `infra/compute.yaml`, image 73 |',
         '| 24, 24b | The registered target rows are below the visible area (the health counts are shown) | image 51 |',
         '| 32 | The authorizer appears by its id, not the word JWT | image 57 |',
         '| 32, 33 | The WebSocket API; the HTTP stage throttling values | image 57 |',
         '| 32 | That no WAF web ACL is attached (absence has no console page here) | security check finding 5 |', '']
if missing:
    index += ['## Not taken', '', '| No. | It would show | Why not |', '| --- | --- | --- |', *missing, '']
(SHOTS / 'INDEX.md').write_text('\n'.join(index))

body, missing_again = tables('screenshots/')
block = ['<!-- screenshots:start -->', '', *body]
if missing_again:
    block += [f'{len(missing_again)} planned screenshots are not taken yet: see [the index](screenshots/INDEX.md#not-taken).', '']
block += ['<!-- screenshots:end -->']
text = TECHNICAL.read_text()
marker = r'<!-- screenshots:start -->.*<!-- screenshots:end -->|\{\{SCREENSHOTS\}\}'
if not re.search(marker, text, re.S):
    raise SystemExit('no screenshot marker in TECHNICAL.md')
TECHNICAL.write_text(re.sub(marker, lambda _: '\n'.join(block), text, flags=re.S))
print(f'index written: {sum(len(r) for _, _, r in GROUPS) - len(missing)} images, {len(missing)} not taken')
