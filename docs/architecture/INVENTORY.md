# As-built inventory

Every resource of the Campus Cafe system, read from the live account and compared with `infra/*.yaml` on **2026-11-30, about 08:15 to 08:50 Thimphu**. All calls were read-only. The account id is written `<account>`; ids of the user pool, app client and network objects are left out.

- **127 resources in 10 CloudFormation stacks** (the nine application stacks and `cafe-budgets`). Every resource in each template exists in its stack, and no stack holds a resource its template lacks.
- Resources that AWS or the application created outside a template are listed [further down](#in-aws-but-not-declared-in-a-template).
- Diagrams: [runtime](runtime.png), [delivery](delivery.png), [network and security](security.png). Proposal comparison: [PROPOSAL_VS_BUILT.md](PROPOSAL_VS_BUILT.md).

**VPC column:** *In VPC* means it has network interfaces or configuration inside `cafe-vpc`; *Outside* means a regional service reached over AWS endpoints; *Global* means IAM, CloudFront or Budgets. No Lambda function is attached to the VPC.

## Resources by stack

Stack membership and status: `aws cloudformation describe-stacks` and `aws cloudformation list-stack-resources --stack-name <stack>` (all with `--region us-east-1`). The E numbers point to [the evidence commands](#evidence-commands).

### `cafe-network` (14 resources, CREATE_COMPLETE)

| Name | Service | Purpose | VPC | Subnet / AZ | Evidence |
| --- | --- | --- | --- | --- | --- |
| cafe-vpc (10.0.0.0/16) | VPC | Network for the load balancer, VPC Link and tasks | Is the VPC | - | E1 |
| cafe-igw | Internet Gateway | Route to AWS public endpoints for the task public IPs | Attached to VPC | - | E2 |
| cafe-igw to cafe-vpc | VPC gateway attachment | Attaches the gateway | Attached to VPC | - | E2 |
| cafe-public-a (10.0.0.0/24) | Subnet | Public subnet | In VPC | us-east-1a | E3 |
| cafe-public-b (10.0.1.0/24) | Subnet | Public subnet | In VPC | us-east-1b | E3 |
| cafe-public-rt | Route table | Local route and 0.0.0.0/0 to the gateway | In VPC | a, b | E4 |
| 0.0.0.0/0 route | Route | Default route to cafe-igw | In VPC | a, b | E4 |
| cafe-public-a association | Route table association | Binds subnet a | In VPC | us-east-1a | E4 |
| cafe-public-b association | Route table association | Binds subnet b | In VPC | us-east-1b | E4 |
| cafe-task-sg | Security group | Tasks: out 443 to anywhere | In VPC | - | E5 |
| cafe-alb-sg | Security group | Load balancer: out 3000 to cafe-task-sg | In VPC | - | E5 |
| cafe-vpclink-sg | Security group | VPC Link: out 80 to cafe-alb-sg, no inbound | In VPC | - | E5 |
| 80 from cafe-vpclink-sg | Security group rule | Inbound to cafe-alb-sg | In VPC | - | E5 |
| 3000 from cafe-alb-sg | Security group rule | Inbound to cafe-task-sg | In VPC | - | E5 |

### `cafe-data` (10 resources, CREATE_COMPLETE)

| Name | Service | Purpose | VPC | Subnet / AZ | Evidence |
| --- | --- | --- | --- | --- | --- |
| cafe-menu | DynamoDB table | Menu items. On demand, KMS aws/dynamodb | Outside | - | E6 |
| cafe-orders | DynamoDB table | Orders. Indexes byStudent, byDate. Stream, new and old images | Outside | - | E6 |
| cafe-connections | DynamoDB table | WebSocket connections. Indexes byUser, byRole. TTL expiresAt | Outside | - | E6 |
| cafe-summaries | DynamoDB table | Daily totals and pickup counters | Outside | - | E6 |
| /cafe/tables/menu | SSM parameter | Table name for menu and order tasks | Outside | - | E7 |
| /cafe/tables/orders | SSM parameter | Table name for the order task | Outside | - | E7 |
| /cafe/tables/connections | SSM parameter | Table name. No code reads it (Lambdas get the name from a stack export) | Outside | - | E7 |
| /cafe/tables/summaries | SSM parameter | Table name for the order task | Outside | - | E7 |
| cafe-code-<account>-us-east-1 | S3 bucket | Packaged Lambda code and templates. AES-256, private | Outside | - | E8 |
| code bucket policy | S3 bucket policy | Denies plain HTTP | Outside | - | E8 |

### `cafe-auth` (8 resources, CREATE_COMPLETE)

| Name | Service | Purpose | VPC | Subnet / AZ | Evidence |
| --- | --- | --- | --- | --- | --- |
| /aws/lambda/cafe-signup | Log group | 7 days | Outside | - | E9 |
| cafe-signup-role | IAM role | Logs only | Global | - | E10 |
| cafe-signup | Lambda | Pre sign-up: college domains only | Outside | - | E11 |
| Cognito may invoke cafe-signup | Lambda permission | Trigger permission | Outside | - | E12 |
| cafe-users | Cognito user pool | Sign-in by email. Lite tier, MFA off | Outside | - | E13 |
| student | Cognito group | Students | Outside | - | E14 |
| staff | Cognito group | Staff routes and staff pushes | Outside | - | E14 |
| cafe-web | Cognito app client | Browser client, no secret | Outside | - | E15 |

### `cafe-compute` (16 resources, UPDATE_COMPLETE)

| Name | Service | Purpose | VPC | Subnet / AZ | Evidence |
| --- | --- | --- | --- | --- | --- |
| cafe-menu-service | ECR repository | Menu images. AES-256, scan on push, keep 5 | Outside | - | E16 |
| cafe-order-service | ECR repository | Order images. AES-256, scan on push, keep 5 | Outside | - | E16 |
| /ecs/cafe-menu | Log group | 7 days | Outside | - | E9 |
| /ecs/cafe-order | Log group | 7 days | Outside | - | E9 |
| cafe-cluster | ECS cluster | Fargate cluster, Container Insights off | Outside | - | E17 |
| cafe-ecs-execution-role | IAM role | Pull images, read /cafe/ parameters, write logs | Global | - | E10 |
| cafe-menu-task-role | IAM role | cafe-menu items; put and delete menu/ photos | Global | - | E10 |
| cafe-order-task-role | IAM role | Read menu; write and query orders; pickup counter | Global | - | E10 |
| cafe-menu (stack holds revision 15) | ECS task definition | ARM64, 0.25 vCPU, 0.5 GB, read-only root | Outside | - | E18 |
| cafe-order (stack holds revision 15) | ECS task definition | ARM64, 0.25 vCPU, 0.5 GB, read-only root | Outside | - | E18 |
| cafe-menu-service | ECS Fargate service | /api/menu*. Public IP. 1 task at capture | In VPC | a, b (task in us-east-1a) | E19 |
| cafe-order-service | ECS Fargate service | /api/orders*. Public IP. 1 task at capture | In VPC | a, b (task in us-east-1b) | E19 |
| menu desired count 1 to 4 | Application Auto Scaling target | Includes 22:00 and 07:00 scheduled actions | Outside | - | E20 |
| order desired count 1 to 4 | Application Auto Scaling target | Includes 22:00 and 07:00 scheduled actions | Outside | - | E20 |
| cafe-menu-cpu-50 | Scaling policy | Target tracking, CPU 50% | Outside | - | E21 |
| cafe-order-cpu-50 | Scaling policy | Target tracking, CPU 50% | Outside | - | E21 |

### `cafe-alb` (6 resources, CREATE_COMPLETE)

| Name | Service | Purpose | VPC | Subnet / AZ | Evidence |
| --- | --- | --- | --- | --- | --- |
| cafe-alb | Application Load Balancer | Internal, path routing | In VPC | a, b | E22 |
| cafe-menu-tg | Target group | IP targets, port 3000, /health | In VPC | a, b | E23 |
| cafe-order-tg | Target group | IP targets, port 3000, /health | In VPC | a, b | E23 |
| HTTP 80 | ALB listener | Default to cafe-order-tg | In VPC | a, b | E24 |
| /api/menu* (priority 10) | Listener rule | To cafe-menu-tg | In VPC | a, b | E25 |
| cafe-vpclink | API Gateway VPC Link | HTTP API into the VPC | In VPC (interfaces) | a, b | E26 |

### `cafe-edge` (13 resources, UPDATE_COMPLETE)

| Name | Service | Purpose | VPC | Subnet / AZ | Evidence |
| --- | --- | --- | --- | --- | --- |
| cafe-site-<account>-us-east-1 | S3 bucket | Website. AES-256, private | Outside | - | E8 |
| site bucket policy | S3 bucket policy | CloudFront read only; denies plain HTTP | Outside | - | E8 |
| cafe-menu-images-<account>-us-east-1 | S3 bucket | Menu photos. CORS POST from the site | Outside | - | E8 |
| photo bucket policy | S3 bucket policy | CloudFront reads menu/; denies plain HTTP | Outside | - | E8 |
| cafe-site-oac | CloudFront origin access control | Signs requests to both buckets | Global | - | E27 |
| cafe-images-path | CloudFront Function | Strips /images | Global | - | E28 |
| cafe-security-headers | CloudFront response headers policy | HSTS, CSP, frame deny | Global | - | E29 |
| cafe-site | CloudFront distribution | Site, /images/menu/*, /api/* | Global | - | E29 |
| cafe-http-api | API Gateway HTTP API | /api/{proxy+} | Outside | - | E30 |
| cafe-cognito-jwt | API authorizer | Checks the Cognito token | Outside | - | E31 |
| VPC Link integration | API integration | To the ALB listener | Outside | - | E32 |
| ANY /api/{proxy+} | API route | JWT required | Outside | - | E33 |
| $default | API stage | Throttle 50/s, burst 100 | Outside | - | E34 |

### `cafe-events` (37 resources, CREATE_COMPLETE)

| Name | Service | Purpose | VPC | Subnet / AZ | Evidence |
| --- | --- | --- | --- | --- | --- |
| cafe-notify-dlq.fifo | SQS FIFO queue | Dead letters, 14 days, SSE-SQS | Outside | - | E35 |
| cafe-notify.fifo | SQS FIFO queue | Notifications; 3 receives then DLQ, SSE-SQS | Outside | - | E35 |
| cafe-admin | SNS topic | Summary and alarm email. Not encrypted | Outside | - | E36 |
| email subscription (confirmed) | SNS subscription | Admin inbox | Outside | - | E37 |
| cafe-pipes-role | IAM role | Read the stream, send to the queue | Global | - | E10 |
| cafe-orders-pipe | EventBridge Pipes | INSERT and MODIFY to the queue, grouped by orderId | Outside | - | E38 |
| cafe-websocket | API Gateway WebSocket API | Live updates | Outside | - | E30 |
| /aws/lambda/cafe-ws-authorizer | Log group | 7 days | Outside | - | E9 |
| cafe-ws-authorizer-role | IAM role | Logs only | Global | - | E10 |
| cafe-ws-authorizer | Lambda | Verifies the token on $connect | Outside | - | E11 |
| /aws/lambda/cafe-ws-connect | Log group | 7 days | Outside | - | E9 |
| cafe-ws-connect-role | IAM role | PutItem on connections | Global | - | E10 |
| cafe-ws-connect | Lambda | Saves the connection, 2 hour expiry | Outside | - | E11 |
| /aws/lambda/cafe-ws-disconnect | Log group | 7 days | Outside | - | E9 |
| cafe-ws-disconnect-role | IAM role | DeleteItem on connections | Global | - | E10 |
| cafe-ws-disconnect | Lambda | Deletes the connection | Outside | - | E11 |
| API may invoke authorizer | Lambda permission | Invoke permission | Outside | - | E12 |
| API may invoke connect | Lambda permission | Invoke permission | Outside | - | E12 |
| API may invoke disconnect | Lambda permission | Invoke permission | Outside | - | E12 |
| cafe-ws-authorizer | API authorizer | REQUEST, token in query string | Outside | - | E31 |
| connect integration | API integration | To cafe-ws-connect | Outside | - | E32 |
| disconnect integration | API integration | To cafe-ws-disconnect | Outside | - | E32 |
| $connect | API route | Custom authorizer | Outside | - | E33 |
| $disconnect | API route | No authorizer | Outside | - | E33 |
| deployment | API deployment | Snapshot of the routes | Outside | - | E34 |
| prod | API stage | Throttle 50/s, burst 100, logging off | Outside | - | E34 |
| /cafe/websocket/endpoint | SSM parameter | WebSocket address. No code reads it (the page gets it in config.json) | Outside | - | E7 |
| /aws/lambda/cafe-notifier | Log group | 7 days | Outside | - | E9 |
| cafe-notifier-role | IAM role | Read queue, query and delete connections, post to sockets | Global | - | E10 |
| cafe-notifier | Lambda | Pushes order changes to browsers | Outside | - | E11 |
| queue to cafe-notifier | Lambda event source mapping | Batch 10, at most 3 at once | Outside | - | E39 |
| /aws/lambda/cafe-summary | Log group | 7 days | Outside | - | E9 |
| cafe-summary-role | IAM role | Query byDate, write summary, publish | Global | - | E10 |
| cafe-summary | Lambda | Daily sales summary | Outside | - | E11 |
| cafe-schedules | Scheduler group | Holds the schedule | Outside | - | E40 |
| cafe-scheduler-role | IAM role | Invoke cafe-summary | Global | - | E10 |
| cafe-daily-summary | EventBridge Scheduler | 20:00 Asia/Thimphu | Outside | - | E41 |

### `cafe-pipeline` (11 resources, CREATE_COMPLETE)

| Name | Service | Purpose | VPC | Subnet / AZ | Evidence |
| --- | --- | --- | --- | --- | --- |
| cafe-github (AVAILABLE) | CodeConnections connection | GitHub source | Outside | - | E42 |
| cafe-artifacts-<account>-us-east-1 | S3 bucket | Pipeline artifacts, 7 days | Outside | - | E8 |
| artifact bucket policy | S3 bucket policy | Denies plain HTTP | Outside | - | E8 |
| /aws/codebuild/cafe-build | Log group | 7 days | Outside | - | E9 |
| /aws/codebuild/cafe-frontend | Log group | 7 days | Outside | - | E9 |
| cafe-codebuild-role | IAM role | Logs, artifacts, push to the two repositories | Global | - | E10 |
| cafe-frontend-deploy-role | IAM role | Sync the site bucket, invalidate CloudFront | Global | - | E10 |
| cafe-codepipeline-role | IAM role | Run builds, deploy the two services | Global | - | E10 |
| cafe-build | CodeBuild project | Lint, test, build and push ARM64 images | Outside | - | E43 |
| cafe-frontend-deploy | CodeBuild project | Publish the site | Outside | - | E43 |
| cafe-pipeline | CodePipeline V2 | Source, Build, Deploy; docs-only pushes skipped | Outside | - | E44 |

### `cafe-monitoring` (10 resources, CREATE_COMPLETE)

| Name | Service | Purpose | VPC | Subnet / AZ | Evidence |
| --- | --- | --- | --- | --- | --- |
| cafe-api-5xx | CloudWatch alarm | API server errors | Outside | - | E45 |
| cafe-api-latency-p95 | CloudWatch alarm | p95 over 500 ms | Outside | - | E45 |
| cafe-unhealthy-targets | CloudWatch alarm | A task failing health checks | Outside | - | E45 |
| cafe-dlq-messages | CloudWatch alarm | Anything in the DLQ | Outside | - | E45 |
| cafe-lambda-errors | CloudWatch alarm | Errors in five functions (not signup) | Outside | - | E45 |
| cafe-summary-missed | CloudWatch alarm | No successful summary in 24 h | Outside | - | E45 |
| cafe-trail-logs-<account>-us-east-1 | S3 bucket | Audit logs, 30 days, AES-256 | Outside | - | E8 |
| trail bucket policy | S3 bucket policy | CloudTrail write; denies plain HTTP | Outside | - | E8 |
| cafe-trail | CloudTrail trail | Management events, one region, log validation | Outside | - | E46 |
| cafe-dashboard | CloudWatch dashboard | Alarms, API, ECS, queue, Lambda | Outside | - | E47 |

### `cafe-budgets` (2 resources, CREATE_COMPLETE)

| Name | Service | Purpose | VPC | Subnet / AZ | Evidence |
| --- | --- | --- | --- | --- | --- |
| cafe-warning ($30 a month) | AWS Budgets | Account-wide cost alert | Global | - | E48 |
| cafe-cap ($60 a month) | AWS Budgets | Account-wide cost alert | Global | - | E48 |

## In AWS but not declared in a template

| What | Where | Why it exists | Evidence |
| --- | --- | --- | --- |
| Default security group of `cafe-vpc` (all traffic from itself, all outbound). No network interface uses it | In VPC | Created with every VPC | `ec2 describe-security-groups`, `describe-network-interfaces` |
| Main route table of `cafe-vpc` (local route only). No subnet uses it | In VPC | Created with every VPC | `ec2 describe-route-tables` |
| Default network ACL (allow all), on both subnets | In VPC | Created with every VPC; no custom ACL | `ec2 describe-network-acls` |
| 6 network interfaces: 2 load balancer, 2 VPC Link (one in each subnet), 2 tasks (one in a, one in b, each with a public IP) | In VPC | Made by ELB, API Gateway and ECS | `ec2 describe-network-interfaces` |
| 2 running tasks, and task definition revision 16 of each family | In VPC / ECS | Registered by the pipeline | `ecs describe-tasks`, `describe-task-definition` |
| 4 scheduled actions (`cafe-{menu,order}-night-stop`, `-morning-start`) | Auto Scaling | Declared inside the scalable targets, so not separate stack resources | `application-autoscaling describe-scheduled-actions` |
| 4 alarms named `TargetTracking-service/cafe-cluster/...` (2 high, 2 low) | CloudWatch | Made by target tracking. The two low alarms are in ALARM because the tasks are idle, which is normal | `cloudwatch describe-alarms` |
| 5 container images in each repository | ECR | Pushed by deploys; the lifecycle rule keeps 5 | `ecr describe-images` |
| Objects in the five buckets (site files, one uploaded menu photo, code packages, artifacts, trail logs) | S3 | Written by deploys, the app and CloudTrail | `s3api list-objects-v2` |
| Users in `cafe-users` (about 3) and table items | Cognito, DynamoDB | Application data; users were not listed | `cognito-idp describe-user-pool`, `dynamodb scan --select COUNT` |
| AWS managed key `alias/aws/dynamodb` | KMS | Created by AWS for table encryption; not a `cafe-` resource | `kms describe-key` |
| A deleted user pool still returned by the tagging API | Tagging index | Left in the index after the rebuild; `describe-user-pool` says it does not exist | `resourcegroupstaggingapi get-resources` |

## Differences: templates and repository vs AWS

| # | Difference | Effect |
| --- | --- | --- |
| 1 | Both ECS services run task definition **revision 16** (image tag `389a458`). `cafe-compute` still records **revision 15** and `ImageTag` `de3b3ab` | Expected: the pipeline deploys outside CloudFormation. Shows as drift |
| 2 | The image `de3b3ab` that `cafe-compute` names for **order-service no longer exists** in its repository. The "keep 5" lifecycle rule expired it on 2026-11-29 at 23:32 Thimphu (CloudTrail `PolicyExecutionEvent`). The same image had first been pushed that morning, so it counted as one of the oldest | Nothing is broken now. A stack update that reuses the stored `ImageTag` would try to run a missing image. `scripts/deploy.sh` passes a new tag, so use it rather than a bare stack update |
| 3 | The deployed `cafe-budgets` template has no `DeletionPolicy: Delete`; the repository file does | None in practice: delete is the default for a budget |
| 4 | The deployed `cafe-auth` and `cafe-events` templates write `Fn::GetAtt` as a list, the files as `A.B`, and carry packaged `CodeUri` values | None: written by `aws cloudformation package`. Meaning is identical |
| 5 | The scalable targets are at min 1, max 4, as the templates say | The temporary min = max = 1 set for the 2026-11-29 demo was replaced by the 07:00 action on 2026-11-30 (observed at 07:00:37 and 07:00:41; first time this action has been seen) |

Compared and found equal: the other seven deployed templates are identical to the files, and the live settings checked for the network, security group rules, load balancer, APIs, tables, queues, pipe, schedule, functions, buckets, trail, alarms and roles agree with them. CloudFormation drift detection was **not** started, because it creates a record in the account.

## What is not used, checked rather than assumed

| Item | Finding | Evidence |
| --- | --- | --- |
| **X-Ray** | **Not used.** `EnableXRay=false`, no sidecar in either task definition, services not instrumented, Lambda tracing `PassThrough`, 0 traces in the last 6 hours | `ecs describe-task-definition`, `lambda list-functions`, `xray get-trace-summaries` |
| **KMS** | **No customer key** (no `alias/cafe*`). AWS managed `alias/aws/dynamodb` encrypts the 4 tables; CodeBuild names `alias/aws/s3`; buckets and ECR use AES-256; queues use SQS-managed keys; **the SNS topic is not encrypted**; SSM parameters are plain `String` | `kms list-aliases`, `describe-key`, `sns get-topic-attributes` |
| **ECS Service Auto Scaling** | **Exists.** 2 targets (1 to 4), 2 CPU policies, 4 scheduled actions | `application-autoscaling describe-*` |
| **Internet Gateway** | **Exists:** `cafe-igw`, attached, default route of both subnets | `ec2 describe-internet-gateways`, `describe-route-tables` |
| **VPC endpoints** | **None.** Tasks reach AWS over their public IPs on 443 | `ec2 describe-vpc-endpoints` |
| NAT Gateway | None | `ec2 describe-nat-gateways` |
| WAF | None: no web ACL on the distribution and no `cafe` ACL. Only API throttling (50/s, burst 100, on both APIs) | `wafv2 list-web-acls`, `cloudfront get-distribution` |
| Flow logs, ALB access logs, CloudFront logs, API access logs | All off | `ec2 describe-flow-logs`, `elbv2 describe-load-balancer-attributes`, `apigatewayv2 get-stages` |
| Custom domain, ACM certificate | None: default CloudFront certificate (which allows TLSv1) | `cloudfront get-distribution` |
| TLS inside the VPC | None: VPC Link to ALB and ALB to tasks are HTTP | `elbv2 describe-listeners` |
| S3 versioning, DynamoDB point-in-time recovery, deletion protection | All off | `s3api get-bucket-versioning`, `dynamodb describe-continuous-backups` |
| Cognito MFA, hosted domain | Off, none | `cognito-idp describe-user-pool` |
| EKS, RDS, EC2 instances, Secrets Manager | No `cafe` stack declares any. Other projects in the shared account were not examined | stack resource lists |

## About the diagram files

The JSON files use the `aws-architecture-lab` version 2 format and were checked in the hosted [simulator](https://main.d35uam9e2t7o65.amplifyapp.com/) (v1.0.0). Read them with these points in mind:

- **One hidden entry for the subnet CIDRs.** The simulator ignores a typed subnet CIDR and splits the VPC range evenly, which would show two `/17`s. Each file holds one **hidden** boundary, `cidr-pin`, with the range `10.0.0.0/23` that the two real subnets make up, so each box shows its real `/24`. The visible VPC box therefore carries `10.0.0.0/16` in its name instead of a CIDR field. The hidden entry is not an AWS resource.
- What the simulator can and cannot run, and every setting added for it, is in [SIMULATION_NOTES.md](SIMULATION_NOTES.md).
- Box names use non-breaking hyphens so that the PNG export does not wrap them. Searching the JSON for `cafe-public-a` with an ordinary hyphen will not match the box label.
- Before each PNG download the editor's move handles were hidden in the page, because the export includes them.
- Task placement (menu in us-east-1a, order in us-east-1b) is as captured. ECS may place the next tasks differently.
- The monthly cost shown at the top of the simulator screenshots is the simulator's own model, not our estimate. Ours is in [COST.md](../COST.md).
- Clean-load screenshots: [runtime](runtime-clean-load.jpg), [delivery](delivery-clean-load.jpg), [security](security-clean-load.jpg).
- One icon for the load balancer and the VPC Link in the runtime view stands for both zones; the security view shows each zone.
- Not every permission is a line. The runtime view omits log delivery to CloudWatch; the security view lists roles beside the thing that assumes them.

## Evidence commands

All were run with `--region us-east-1`.

| Id | Command |
| --- | --- |
| E1 | `aws ec2 describe-vpcs --vpc-ids <vpc-id>` |
| E2 | `aws ec2 describe-internet-gateways --filters Name=attachment.vpc-id,Values=<vpc-id>` |
| E3 | `aws ec2 describe-subnets --filters Name=vpc-id,Values=<vpc-id>` |
| E4 | `aws ec2 describe-route-tables --filters Name=vpc-id,Values=<vpc-id>` |
| E5 | `aws ec2 describe-security-groups --filters Name=vpc-id,Values=<vpc-id>` |
| E6 | `aws dynamodb describe-table --table-name <name>` |
| E7 | `aws ssm get-parameters-by-path --path /cafe/ --recursive` |
| E8 | `aws s3api get-bucket-encryption / get-public-access-block / get-bucket-policy --bucket <name>` |
| E9 | `aws logs describe-log-groups --log-group-name-prefix <prefix>` |
| E10 | `aws iam get-role, list-role-policies, get-role-policy --role-name <name>` |
| E11 | `aws lambda list-functions` |
| E12 | `aws lambda get-policy --function-name <name>` |
| E13 | `aws cognito-idp describe-user-pool --user-pool-id <id>` |
| E14 | `aws cognito-idp list-groups --user-pool-id <id>` |
| E15 | `aws cognito-idp describe-user-pool-client` |
| E16 | `aws ecr describe-repositories; get-lifecycle-policy` |
| E17 | `aws ecs describe-clusters --clusters cafe-cluster` |
| E18 | `aws ecs describe-task-definition` |
| E19 | `aws ecs describe-services; describe-tasks --cluster cafe-cluster` |
| E20 | `aws application-autoscaling describe-scalable-targets / describe-scheduled-actions --service-namespace ecs` |
| E21 | `aws application-autoscaling describe-scaling-policies --service-namespace ecs` |
| E22 | `aws elbv2 describe-load-balancers --names cafe-alb` |
| E23 | `aws elbv2 describe-target-groups; describe-target-health` |
| E24 | `aws elbv2 describe-listeners` |
| E25 | `aws elbv2 describe-rules` |
| E26 | `aws apigatewayv2 get-vpc-links` |
| E27 | `aws cloudfront get-origin-access-control` |
| E28 | `aws cloudfront describe-function --name cafe-images-path` |
| E29 | `aws cloudfront get-distribution --id <id>` |
| E30 | `aws apigatewayv2 get-apis` |
| E31 | `aws apigatewayv2 get-authorizers` |
| E32 | `aws apigatewayv2 get-integrations` |
| E33 | `aws apigatewayv2 get-routes` |
| E34 | `aws apigatewayv2 get-stages` |
| E35 | `aws sqs get-queue-attributes --attribute-names All` |
| E36 | `aws sns get-topic-attributes` |
| E37 | `aws sns list-subscriptions-by-topic (protocol and status only)` |
| E38 | `aws pipes describe-pipe --name cafe-orders-pipe` |
| E39 | `aws lambda list-event-source-mappings --function-name cafe-notifier` |
| E40 | `aws scheduler list-schedule-groups` |
| E41 | `aws scheduler get-schedule --group-name cafe-schedules --name cafe-daily-summary` |
| E42 | `aws codeconnections get-connection` |
| E43 | `aws codebuild batch-get-projects` |
| E44 | `aws codepipeline get-pipeline --name cafe-pipeline` |
| E45 | `aws cloudwatch describe-alarms --alarm-name-prefix cafe-` |
| E46 | `aws cloudtrail get-trail, get-trail-status, get-event-selectors` |
| E47 | `aws cloudwatch list-dashboards` |
| E48 | `aws budgets describe-budgets --account-id <account>` |
