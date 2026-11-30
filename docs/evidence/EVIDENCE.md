# Evidence index

| file | what it proves | requirement |
|------|----------------|-------------|
| phase0/20261128-220851-budgets-template-valid.txt | Budgets template passes lint and validation (not deployed) | Phase 0: budget alerts (partial) |
| phase0/20261128-221103-commit-msg-hook-strips-ai-attribution.txt | Hook strips AI attribution and keeps human co-authors | Phase 0: no AI attribution in commits |
| phase0/20261128-220851-tool-versions.txt | Required tools are installed (node 24) | Phase 0: tools found |
| phase0/20261128-221400-budgets-deployed-with-alerts.txt | Budgets cafe-warning $30 and cafe-cap $60 are deployed with email alerts | Phase 0: budget alerts |
| phase-a/20261128-223125-npm-test-passes.txt | 103 unit tests pass for both services: prices, order limit, pickup code, one write, status steps, staff checks | Phase A: npm test passes |
| phase-a/20261128-223125-npm-lint-passes.txt | ESLint passes for both services | Code quality: lint |
| phase-a/20261128-223125-compose-up-build-healthy.txt | Compose builds ARM64 non-root images, creates the four tables, services are healthy | Phase A: runs in docker compose; ARM64 |
| phase-a/20261128-223125-local-smoke-order-rules.txt | curl run: pickup code, server prices, 4th open order rejected, student gets 403, status only moves forward | Phase A: order checkpoint and business rules |
| phase-a/20261128-164838Z-a2-npm-test-passes.txt | 183 unit tests pass: both services and all 6 Lambdas | Phase A: npm test passes |
| phase-a/20261128-164838Z-a2-npm-lint-passes.txt | ESLint passes for both services and the Lambdas | Code quality: lint |
| phase-a/20261128-164838Z-a2-compose-up-healthy.txt | Local stack builds and is healthy | Phase A: runs in docker compose |
| phase-a/20261128-164838Z-a2-local-smoke.txt | API checkpoint still passes after A2 | Phase A: order checkpoint and business rules |
| phase-a/20261128-164838Z-a2-ui-mocked-cognito-and-websocket.txt | Page behaviour for sign-up, sign-in, refresh and WebSocket, with Cognito, API and socket faked in the browser | Frontend: auth and live updates (mocked, not AWS) |
| phase-a/20261128-164950Z-ui-checkpoint-log.txt | Browser checkpoint log: order, Ready banner by polling, menu management, escaping, staff only | Phase A: browser checkpoint |
| phase-a/20261128-164950Z-ui-student-menu-with-prices-and-sold-out.png | Menu with Nu prices and a sold-out item on a phone-sized screen | Student page: menu |
| phase-a/20261128-164950Z-ui-student-order-placed-with-pickup-code.png | Order placed, pickup code shown large | Student page: ordering |
| phase-a/20261128-164950Z-ui-staff-board-new-order.png | Staff board shows the new order | Staff page: live board |
| phase-a/20261128-164950Z-ui-student-ready-banner-through-polling.png | Green Ready banner received through polling | Student page: Ready alert (polling fallback) |
| phase-a/20261128-164950Z-ui-staff-board-order-ready.png | Order in the Ready column | Staff page: moving orders |
| phase-b/20261128-174155Z-validate-all-templates.txt | cfn-lint, sam validate --lint and validate-template pass on all 10 templates; tags, deletion policy, IAM and export rules pass | Phase B: templates validate |
| phase-b/20261128-174155Z-script-tests-fake-aws.txt | Deploy order, idempotence, teardown order and confirmation, password handling and smoke checks, against fakes (not AWS) | Phase B: scripts |
| phase-b/20261128-174155Z-npm-test-and-lint.txt | Unit tests and lint still pass | Code quality |
| phase-b/20261128-174155Z-local-smoke-after-dockerfile-change.txt | Service images still work after adding the base image build argument | Phase A checkpoint still passes |
| phase-b/20261128-174155Z-nothing-deployed.txt | The only live cafe stack is cafe-budgets; no cafe buckets or other tagged resources | Phase B: nothing deployed |
| phase-b/20261128-175859Z-ssm-cloudtrail-validate-all-templates.txt | All templates and project rules pass after adding CloudTrail and Parameter Store | Security and config: templates validate |
| phase-b/20261128-175859Z-ssm-cloudtrail-script-tests-fake-aws.txt | Script tests, including stopping the trail and retrying a failed deletion, against fakes | Phase B: scripts |
| phase-b/20261128-175859Z-ssm-cloudtrail-nothing-deployed.txt | No cafe trail, parameters or new stacks exist | Phase B: nothing deployed |
| phase-c1/20261128-184017Z-stacks-create-complete.txt | cafe-network, cafe-data and cafe-auth are CREATE_COMPLETE with no failed events | Layer 1: stacks deployed from code |
| phase-c1/20261128-184017Z-four-tables-indexes-streams-ttl.txt | Four tables with the byStudent, byDate, byUser and byRole indexes, stream on cafe-orders, TTL on connections, and the parameters | Layer 1: all four tables exist |
| phase-c1/20261128-184017Z-user-pool-groups-immutable-email.txt | User pool has student and staff groups, immutable email, no client secret and the sign-up trigger | Layer 1: auth configuration |
| phase-c1/20261128-184017Z-network-subnets-security-groups.txt | Two public subnets in two AZs, no NAT Gateway, security group chain | Network design |
| phase-c1/20261128-184017Z-signup-non-college-rejected.txt | A gmail sign-up is rejected by the pre-signup Lambda; no users exist. The college address was checked against the Lambda only | Layer 1: non-college email rejected |
| phase-c1/20261128-184017Z-what-is-running.txt | No hourly billed resources after layer 1 | Cost control |
| phase-c2/20261128-185901Z-stacks-complete.txt | Layer 2 stacks complete with no failed events; CloudFront URL | Layer 2: deployed from code |
| phase-c2/20261128-185901Z-test-users-created.txt | One student and one staff test user created | Layer 2: test users |
| phase-c2/20261128-185901Z-smoke-through-cloudfront.txt | 401 without a token, order returns a pickup code, student 403 on status route, 429 under load | Layer 2 checkpoint |
| phase-c2/20261128-185901Z-browser-order-through-cloudfront.txt | Order placed in a real browser through CloudFront and Cognito | Layer 2: browser order |
| phase-c2/20261128-185901Z-cloudfront-student-pickup-code.png | Pickup code on the live site | Layer 2: browser order |
| phase-c2/20261128-185901Z-cloudfront-staff-board.png | Order on the live staff board | Staff page on AWS |
| phase-c2/20261128-185901Z-cloudfront-student-ready-by-polling.png | Ready banner on the live site by polling (no WebSocket yet) | Polling fallback on AWS |
| phase-c2/20261128-185901Z-ecs-steady-targets-healthy.txt | Services steady, ALB targets healthy, ARM64 task definitions, injected parameters, auto scaling, throttling | ECS and ALB health |
| phase-c2/20261128-185901Z-orders-in-dynamodb.txt | The test orders and pickup counter in DynamoDB | Order stored in cafe-orders |
| phase-c2/20261128-185901Z-ecr-image-scan.txt | Scan on push ran; lists 1 critical, 4 high and 1 medium finding per image | Security: image scanning |
| phase-c2/20261128-185901Z-what-is-running.txt | Running resources after layer 2 | Cost control |
| phase-c3/20261128-195828Z-stacks-events-and-monitoring-deployed.txt | Events and monitoring stacks deployed; pipe, event source, runtimes, no WebSocket logging, confirmed subscription; includes the failed first attempt | Layer 3: deployed from code |
| phase-c3/20261128-195828Z-websocket-auth-and-status-pushes.txt | Bad tokens rejected, valid tokens connect, connection rows, student receives Preparing and Ready in about 1.4 s | Layer 3: WebSocket and live status |
| phase-c3/20261128-195828Z-browser-ready-banner-over-websocket.txt | Browser: both pages live, Ready banner 825 ms after the staff click | Layer 3 checkpoint: banner under 2 s, live board |
| phase-c3/20261128-195828Z-cloudfront-student-pickup-code.png | Order placed on the live site | Layer 3: browser order |
| phase-c3/20261128-195828Z-cloudfront-staff-board-websocket.png | Staff board on the live site | Layer 3: live staff board |
| phase-c3/20261128-195828Z-cloudfront-student-ready-by-websocket.png | Ready banner received over the WebSocket | Layer 3 checkpoint: banner |
| phase-c3/20261128-195828Z-stale-connection-deleted-after-410.txt | Notifier deletes a gone connection after a 410 | Failure path: stale connection |
| phase-c3/20261128-195828Z-order-201-while-notifier-off.txt | Orders return 201 with the notifier off, messages wait and are delivered after; real Pipes message body | Failure path: notify path broken |
| phase-c3/20261128-195828Z-poison-message-to-dlq-and-alarm.txt | Poisoned message in the DLQ after 3 receives, alarm ALARM with email action, then cleared | Layer 3 checkpoint: DLQ and alarm |
| phase-c3/20261128-195828Z-six-alarms-dashboard-and-trail.txt | 6 alarms, the dashboard, and CloudTrail logging to its bucket | Monitoring and audit |
| phase-c3/20261128-195828Z-restored-and-running.txt | Everything restored after the tests; drift check and the false positive explained; running resources | Failure tests restored |
| phase-c4/20261128-204418Z-drift-check-schedule-in-correct-group.txt | All 8 stacks in sync; the schedule is checked in cafe-schedules | Everything managed as code: drift check |
| phase-c4/20261128-204418Z-schedule-enabled-2000-thimphu.txt | Schedule enabled, cron 20:00, Asia/Thimphu | Layer 4: daily schedule |
| phase-c4/20261128-204418Z-bydate-query-and-expected-totals.txt | byDate query result and independently computed totals | Layer 4: summary inputs |
| phase-c4/20261128-204418Z-summary-run-1-row-and-publish.txt | Manual invoke writes the DATE# row, totals match, function logs summary sent | Layer 4 checkpoint: row written and email sent |
| phase-c4/20261128-204418Z-summary-run-2-safe-to-repeat.txt | Second run leaves one row with the same totals | Layer 4: safe to repeat |
| phase-c4/20261128-204418Z-summary-email-sns-metrics.txt | SNS metrics show both summaries published and delivered, none failed | Layer 4 checkpoint: email delivery |
| phase-c4/20261128-204418Z-summary-missed-alarm-ok.txt | cafe-summary-missed went from ALARM to OK; all 6 alarms OK | Monitoring: missed summary alarm |
| phase-c4/20261128-204418Z-what-is-running.txt | Running resources after layer 4 | Cost control |
| phase-c5/20261128-205450Z-before-first-pipeline-run.txt | Connection available; images, task definitions, site objects and invalidations before the run | Layer 5: starting point |
| phase-c5/20261128-205450Z-pipeline-deployed-connection-pending.txt | Pipeline, ARM build projects (privileged only for Docker), artifact bucket; connection pending and expected first failure | Layer 5: pipeline from code |
| phase-c5/20261128-205450Z-pipeline-all-stages-succeeded.txt | A push to main triggered the pipeline and Source, Build and Deploy succeeded | Layer 5 checkpoint: push redeploys on its own |
| phase-c5/20261128-205450Z-codebuild-logs-build-and-frontend.txt | ARM build ran lint and 183 tests and pushed both images; frontend published | CI: tests before deploy |
| phase-c5/20261128-205450Z-new-image-tags-in-ecr.txt | Both repositories have an image tagged with the commit id; scan results | Layer 5: images tagged by commit |
| phase-c5/20261128-205450Z-ecs-rolled-to-new-task-definition.txt | Both services rolled to revision 2 with the new image and healthy targets | Layer 5: ECS rolling deploy |
| phase-c5/20261128-205450Z-frontend-synced-and-invalidated.txt | Site objects updated, invalidation of /* completed, served files match the commit | Layer 5: frontend through the pipeline |
| phase-c5/20261128-205450Z-live-site-and-smoke-after-deploy.txt | Smoke, browser and WebSocket checks pass after the deployment | Deployment did not break the app |
| phase-c5/20261128-205450Z-alarms-and-drift-after-deploy.txt | All 6 alarms OK; expected task definition drift | Layer 5 checkpoint: 6 alarms exist |
| phase-d1/20261128-214620Z-cost-estimate-since-first-deployment.txt | Estimated spend from recorded usage | Cost control |
| phase-d1/20261128-214620Z-ecr-scan-before-and-after.txt | Findings before, none after apk upgrade; tasks run the new images | D1: image vulnerabilities fixed |
| phase-d1/20261128-214620Z-load-network-baseline.txt | Latency that is network alone, from the load generator | Load test: context |
| phase-d1/20261128-214620Z-load-realistic-100-users.txt | 100 users, 5 minutes: 7,252 requests, 0 errors, 0 429 | Phase D: load test with 100 users |
| phase-d1/20261128-214620Z-load-realistic-raw.json | Raw results and task count timeline, realistic run | Phase D: load test data |
| phase-d1/20261128-214620Z-load-realistic-server-metrics.txt | Server p95 21 ms and CPU for the realistic run | Phase D: p95 under 500 ms |
| phase-d1/20261128-214620Z-load-scale-500-browsing-users.txt | Menu service scaled from 1 to 4 tasks, order to 3 | Phase D: ECS scaling 1 to 4 |
| phase-d1/20261128-214620Z-load-scale-in.txt | Services back to 1 task after the stress run | Phase D: scale in |
| phase-d1/20261128-214620Z-load-scale-raw.json | Raw results of the scaling run | Phase D: load test data |
| phase-d1/20261128-214620Z-load-scale-server-metrics.txt | p95 615 ms before and 12 ms after scaling; 502s and alarms | Phase D: p95 and errors under overload |
| phase-d1/20261128-214620Z-load-scale-test-scale-in.txt | Services back to 1 task | Phase D: scale in |
| phase-d1/20261128-214620Z-load-scale-test-throttle-changed-and-restored.txt | Throttle raised for the scaling run and restored to 50/100 | Load test: settings restored |
| phase-d1/20261128-214620Z-load-scale-test-users-deleted.txt | Test users removed | Clean up |
| phase-d1/20261128-214620Z-load-stress-200-users.txt | 200 user stress run, scaled to 2 tasks | Phase D: scaling |
| phase-d1/20261128-214620Z-load-stress-raw.json | Raw results of the stress run | Phase D: load test data |
| phase-d1/20261128-214620Z-load-stress-server-metrics.txt | Server metrics and scaling activity, stress run | Phase D: scaling |
| phase-d1/20261128-214620Z-load-stress-throttle-changed-and-restored.txt | Throttle raised for the stress run and restored | Load test: settings restored |
| phase-d1/20261128-214620Z-load-test-users-deleted.txt | Test users removed | Clean up |
| phase-d1/20261128-214620Z-pipeline-run-and-trigger-filter.txt | The batched push and the script fix deployed; trigger excludes docs/** | D1: pipeline |
| phase-d1/20261128-214620Z-security-check.txt | 83 pass, 16 findings, 0 fail across network, S3, IAM, encryption, audit and secrets | Phase D: security check |
| phase-d1/20261128-214620Z-docs-only-push-did-not-start-pipeline.txt | A push that only changed docs/ started no pipeline run | D1: pipeline ignores docs only changes |
| phase-d1/20261128-214620Z-final-state.txt | Running resources, restored settings, alarms and drift at the end of D1 | D1: restored state and cost control |
| phase-d2a/20261129-001135Z-fixes-deployed.txt | Read only root, writable /tmp, new timeouts, security headers and HTTPS only bucket policies live | D2a: fixes deployed |
| phase-d2a/20261129-001135Z-smoke-browser-websocket-after-fixes.txt | Smoke 10, browser 11 including content security policy, WebSocket 19 all pass | D2a: app works after fixes |
| phase-d2a/20261129-001135Z-security-check-after-fixes.txt | 91 pass, 13 findings, 0 fail | D2a: findings 3, 6 and 10 fixed |
| phase-d2a/20261129-001135Z-load-502-throttle-changed-and-restored.txt | Throttle raised for the short run and restored to 50/100 | Load test: setting restored |
| phase-d2a/20261129-001135Z-load-502-300-users.txt | 300 users, 3 minutes, 53,852 requests, 0 errors | D2a: load run |
| phase-d2a/20261129-001135Z-load-502-raw.json | Raw results of the short load run | D2a: load run data |
| phase-d2a/20261129-001135Z-load-502-users-deleted.txt | Load test users removed | Clean up |
| phase-d2a/20261129-001135Z-load-502-before-and-after.txt | Load balancer 502s: 39 to 50 before in comparable stretches, 0 after | D2a: 502s fixed |
| phase-d2a/20261129-001135Z-clean-data-before.txt | What was to be deleted, all test accounts | D2a: test data cleanup |
| phase-d2a/20261129-001135Z-clean-data-deleted.txt | Orders, connections and summaries cleared, menu unchanged, staff board empty | D2a: clean data |
| phase-d2a/20261129-001135Z-staff-board-empty.png | Empty staff board with the menu intact | D2a: clean data |
| phase-d2a/20261129-001135Z-teardown.txt | scripts/teardown.sh deleted all 9 stacks in 2325 s | D2a: delete test |
| phase-d2a/20261129-001135Z-nothing-left-after-teardown.txt | 36 kinds of resource checked, only the budgets left | D2a: nothing left after teardown |
| phase-d2a/20261129-001135Z-rebuild-deploy-all.txt | deploy.sh all rebuilt 9 stacks from code in 1354 s with no failed events | Phase D: rebuild from code |
| phase-d2a/20261129-001135Z-rebuild-approvals-and-users.txt | GitHub connection available, email subscription confirmed, two test users created | D2a: manual steps and users |
| phase-d2a/20261129-001135Z-rebuild-smoke.txt | Smoke 10 of 10 on the rebuilt site | D2a: rebuilt app works |
| phase-d2a/20261129-001135Z-rebuild-browser.txt | Browser check 11 of 11, Ready banner in 1310 ms | D2a: rebuilt app works |
| phase-d2a/20261129-001135Z-rebuild-websocket.txt | WebSocket check 19 of 19 | D2a: live updates after rebuild |
| phase-d2a/20261129-001135Z-rebuild-cloudfront-student-pickup-code.png | Pickup code on the new site | D2a: rebuilt app works |
| phase-d2a/20261129-001135Z-rebuild-cloudfront-staff-board-websocket.png | Staff board with the new order on the new site | D2a: rebuilt app works |
| phase-d2a/20261129-001135Z-rebuild-cloudfront-student-ready-by-websocket.png | Ready banner on the new site | D2a: rebuilt app works |
| phase-d2a/20261129-001135Z-rebuild-summary-email.txt | Daily summary run after the subscription was confirmed | Layer 4 after rebuild |
| phase-d2a/20261129-001135Z-rebuild-pipeline.txt | One pipeline run succeeded, then smoke 10 of 10 | Layer 5 after rebuild |
| phase-d2a/20261129-001135Z-rebuild-clean-data.txt | Rebuild test orders removed, queues empty, menu 9 items | D2a: clean data |
| phase-d2b/20261129-073719Z-npm-test-and-lint.txt | 187 unit tests and lint pass | D2b: current test counts |
| phase-d2b/20261129-073719Z-script-tests.txt | 67 script tests pass against a fake AWS | D2b: current test counts |
| phase-d2b/20261129-073719Z-validate.txt | 10 templates, 0 failures | D2b: templates validate |
| phase-d2b/20261129-073719Z-stack-statuses.txt | All cafe stacks complete | D2b: screenshot source |
| phase-d2b/20261129-073719Z-healthy-targets.txt | Healthy targets in two zones, services 1 of 1 | D2b: screenshot source |
| phase-d2b/20261129-073719Z-pipeline-stages.txt | Latest pipeline run succeeded | D2b: screenshot source |
| phase-d2b/20261129-073719Z-alarms.txt | State of the six alarms | D2b: screenshot source |
| phase-d2b/20261129-073719Z-api-routes-and-stages.txt | Routes, authorisation and stage throttling | D2b: screenshot source |
| phase-d2b/20261129-073719Z-live-site-screenshots.txt | One order through the live site while taking screenshots, Ready banner in 808 ms, board left empty | D2b: screenshot source |
| phase-d3/20261129-084005Z-80-d3-menu-item-added.png | Screenshot 80 (see screenshots/INDEX.md) | T4 |
| phase-d3/20261129-084005Z-81-d3-menu-price-edited.png | Screenshot 81 (see screenshots/INDEX.md) | T4 |
| phase-d3/20261129-084005Z-82-d3-menu-student-sees-sold-out.png | Screenshot 82 (see screenshots/INDEX.md) | T4 |
| phase-d3/20261129-084005Z-83-d3-menu-student-refused.png | Screenshot 83 (see screenshots/INDEX.md) | A4 |
| phase-d3/20261129-084005Z-84-d3-menu-item-deleted.png | Screenshot 84 (see screenshots/INDEX.md) | T4 |
| phase-d3/20261129-084005Z-85-d3-limit-fourth-order-refused.png | Screenshot 85 (see screenshots/INDEX.md) | S4 |
| phase-d3/20261129-084005Z-86-d3-limit-accepted-after-collected.png | Screenshot 86 (see screenshots/INDEX.md) | S4 |
| phase-d3/20261129-084005Z-cleanup.txt | Test orders removed; orders, counter, menu, connections and queues as before | D3: no test data left |
| phase-d3/20261129-084005Z-menu-management.txt | Menu add, price edit, unavailable, delete through CloudFront; student 403; menu unchanged (17 of 17) | T4, A4 |
| phase-d3/20261129-084005Z-open-order-limit.txt | 4th order refused, accepted after Collected, 10 at once gave 3 (12 of 12) | S4 |
| phase-d3/20261129-084005Z-polling-first-attempt-script-error.txt | Superseded: the test script ordered outside the page, so the card never appeared | D3: kept for honesty |
| phase-d3/20261129-084548Z-cleanup.txt | Test orders removed; orders, counter, menu, connections and queues as before | D3: no test data left |
| phase-d3/20261129-084548Z-polling-second-attempt-script-error.txt | Superseded: 1 check failed because the script left other pages connected | D3: kept for honesty |
| phase-d3/20261129-084803Z-87-d3-polling-status-updated.png | Screenshot 87 (see screenshots/INDEX.md) | S10 |
| phase-d3/20261129-084803Z-88-d3-polling-ready-banner.png | Screenshot 88 (see screenshots/INDEX.md) | S10 |
| phase-d3/20261129-084803Z-cleanup.txt | Test orders removed; orders, counter, menu, connections and queues as before | D3: no test data left |
| phase-d3/20261129-084803Z-final-state.txt | Independent check: data as before, services 1 of 1, alarms OK | D3: no test data left |
| phase-d3/20261129-084803Z-polling-fallback.txt | Status updates arrive by polling with the WebSocket broken (10 of 10) | S10 |
| phase-e-upload/20261129-145653Z-local-ui-checkpoint-log.txt | Local stack browser checkpoint after the change | Phase E |
| phase-e-upload/20261129-145653Z-local-ui-staff-board-new-order.png | Local stack browser checkpoint after the change | Phase E |
| phase-e-upload/20261129-145653Z-local-ui-staff-board-order-ready.png | Local stack browser checkpoint after the change | Phase E |
| phase-e-upload/20261129-145653Z-local-ui-student-menu-with-prices-and-sold-out.png | Local stack browser checkpoint after the change | Phase E |
| phase-e-upload/20261129-145653Z-local-ui-student-order-placed-with-pickup-code.png | Local stack browser checkpoint after the change | Phase E |
| phase-e-upload/20261129-145653Z-local-ui-student-ready-banner-through-polling.png | Local stack browser checkpoint after the change | Phase E |
| phase-e-upload/20261129-150638Z-bucket-and-iam.txt | Photo bucket private, encrypted, tagged; CORS POST from the site only; task role may put and delete under menu/ only | T5, IAM |
| phase-e-upload/20261129-151948Z-aws-browser.txt | Browser order and Ready banner after the deployment (11 of 11) | Phase E |
| phase-e-upload/20261129-151948Z-aws-bundled-photos.txt | All 8 bundled photos load | T5 |
| phase-e-upload/20261129-151948Z-aws-smoke.txt | Smoke test after the deployment (10 of 10) | Phase E |
| phase-e-upload/20261129-151948Z-aws-staff-item-added.png | Item added with its photo | T5 |
| phase-e-upload/20261129-151948Z-aws-staff-photo-preview.png | Staff form with the resized photo preview | T5 |
| phase-e-upload/20261129-151948Z-aws-student-menu-bundled-photos.png | Bundled photos still show on the student menu | T5 |
| phase-e-upload/20261129-151948Z-aws-student-sees-uploaded-photo.png | Student menu showing the uploaded photo | T5 |
| phase-e-upload/20261129-151948Z-aws-upload-test.txt | Staff upload, student view through CloudFront, student 403, oversize and wrong type refused, delete removes the photo (27 of 27) | T5, A4 |
| phase-e-upload/20261129-151948Z-aws-websocket.txt | WebSocket test (17 of 19; the 2 failures explained in the file) | Phase E |
| phase-e-upload/20261129-151948Z-cleanup.txt | Test orders removed; earlier orders and menu unchanged; photo bucket empty | Phase E: no test data left |
| phase-e-upload/20261129-151948Z-drift.txt | cafe-edge and cafe-compute in sync after deploy.sh | Phase E |
| phase-e-upload/20261129-151948Z-local-tests.txt | Lint, unit, browser, script and template checks | T5, P10 |
| phase-e-upload/20261129-151948Z-local-upload-preview.png | Upload preview in the faked browser test | T5 |
| phase-e-upload/20261129-151948Z-cloudfront-student-pickup-code.png | Pickup code in the browser after the deployment | Phase E |
| phase-e-upload/20261129-151948Z-cloudfront-staff-board-websocket.png | Staff board after the deployment | Phase E |
| phase-e-upload/20261129-151948Z-cloudfront-student-ready-by-websocket.png | Ready banner after the deployment | Phase E |
| phase-e-upload/20261129-162630Z-night-stop-observed.txt | Both services scaled to 0 by the 22:00 scheduled action | P7 |
| phase-e-upload/20261129-155727Z-post-pipeline-upload-test.txt | Upload test on the pipeline deployment (27 of 27) | T5 |
| phase-e-upload/20261129-155727Z-post-pipeline-upload-first-run.txt | First run, stopped on a network error; kept for honesty | Phase E |
| phase-e-upload/20261129-155727Z-post-pipeline-smoke.txt | Smoke test on the pipeline deployment (10 of 10) | Phase E |
| phase-e-upload/20261129-155727Z-post-pipeline-browser.txt | Browser test on the pipeline deployment (11 of 11) | Phase E |
| phase-e-upload/20261129-155727Z-post-pipeline-cleanup.txt | Two test orders removed; data unchanged | Phase E: no test data left |
| phase-f/20261130-031715Z-scheduled-summary-observed.txt | Schedule settings; summary logged at 20:00:19 Thimphu; SNS 1 delivered, 0 failed | D1, D2 scheduled run |
| phase-f/20261130-031715Z-morning-start-observed.txt | 22:00 stop and 07:00 start in the scaling activities; services 1 of 1 | P7 |
| phase-f/20261130-031715Z-compute-image-tag.txt | The compute stack names an image tag no longer in the order repository; services run revision 16 | Known deployment risk |
| phase-f/20261130-031715Z-running-state.txt | Six alarms OK and both services 1 of 1 at capture | O2 |
| phase-f/20261130-031841Z-log-retention.txt | All 10 cafe log groups keep 7 days | O4 |
| phase-f/20261130-031841Z-ecr-lifecycle-observed.txt | Keep-5 rule on both repositories and the images it expired | P8 |
| phase-e-upload/20261129-151948Z-security-check.txt | Partial security check after the photo upload; one step did not return | Security |
