# Architecture: the CloudFormation stacks

Request path: browser → CloudFront → S3 (site) or HTTP API (`/api/*`, Cognito JWT, throttled) → VPC Link → internal ALB → ECS Fargate (menu-service, order-service) → DynamoDB.

Menu photos: the menu service signs an upload, the browser posts the photo to the private `cafe-menu-images-<account>-us-east-1` bucket (in `cafe-edge`), and CloudFront serves it at `/images/menu/*` through the same Origin Access Control; the `cafe-images-path` function removes `/images`.

Event path: `cafe-orders` stream → EventBridge Pipe → `cafe-notify.fifo` → notifier Lambda → WebSocket API → browsers. Failures go to `cafe-notify-dlq.fifo` after 3 receives.

Daily: EventBridge Scheduler (20:00 Asia/Thimphu) → summary Lambda → `cafe-summaries` and SNS `cafe-admin`.

Delivery: push to `main` → CodePipeline → CodeBuild (lint, tests, images to ECR) → ECS rolling deploy → frontend upload and cache clear.

## Stacks, in deployment order

| Stack | Template | Layer | Contains | Parameters | Imports from |
| --- | --- | --- | --- | --- | --- |
| `cafe-network` | `infra/network.yaml` | 1 | VPC `10.0.0.0/16`, two public subnets in two AZs, Internet Gateway, route table and the VPC Link, ALB and task security groups. | none | nothing |
| `cafe-data` | `infra/data.yaml` | 1 | The four DynamoDB tables (on-demand, AWS managed key, stream on `cafe-orders`), their names in Parameter Store and the bucket for packaged Lambda code. | none | nothing |
| `cafe-auth` | `infra/auth.yaml` | 1 | Cognito user pool `cafe-users` (email sign-in, immutable email), `student` and `staff` groups, the web app client and the pre-signup Lambda. | `AllowedEmailDomains` | nothing |
| `cafe-alb` | `infra/alb.yaml` | 2 | Internal ALB, HTTP listener, the two target groups, the `/api/menu*` rule and the API Gateway VPC Link. | none | network |
| `cafe-compute` | `infra/compute.yaml` | 2 | ECR repositories, ECS cluster, execution and task roles, log groups, ARM64 task definitions, services, auto scaling and the night-time stop. | `DeployServices`, `ImageTag`, `DesiredCount`, `EnableXRay`, `AdotImage` | network, data, alb |
| `cafe-edge` | `infra/edge.yaml` | 2 | Private site and menu photo buckets with Origin Access Control, HTTP API with the Cognito JWT authorizer and throttling, and CloudFront. | `ThrottleRateLimit`, `ThrottleBurstLimit`, `WebSocketUrl` | auth, alb |
| `cafe-events` | `infra/events.yaml` | 3 | SQS FIFO queue and DLQ, EventBridge Pipe, SNS topic `cafe-admin`, WebSocket API, the WebSocket, notifier and summary Lambdas, the 8 pm schedule and the WebSocket URL in Parameter Store. | `AdminEmail` (required), `StaffGroup` | data, auth |
| `cafe-pipeline` | `infra/pipeline.yaml` | 5 | GitHub connection, artifact bucket, two CodeBuild projects and the pipeline. | `GitHubRepo`, `BranchName` | auth, compute, edge, events |
| `cafe-monitoring` | `infra/monitoring.yaml` | 5 | Six alarms to `cafe-admin`, the dashboard `cafe-dashboard`, and the CloudTrail trail `cafe-trail` with its log bucket. | none | alb, compute, edge, events |

`cafe-budgets` (`infra/budgets.yaml`) is a separate small stack with the two account-wide cost budgets and their email alerts. It was deployed in Phase 0, is not part of any layer, imports and exports nothing, and `teardown.sh` keeps it unless run with `--include-budgets`.

`edge` deploys before `events`, so it does not import the WebSocket URL. `deploy.sh` passes it in as a parameter after layer 3.

## Exports

An export cannot be changed or deleted while another stack imports it, which is why teardown runs in reverse order.

### cafe-network

| Export | Output | Imported by |
| --- | --- | --- |
| `cafe-vpc-id` | VpcId | alb |
| `cafe-public-subnet-a` | PublicSubnetAId | alb, compute |
| `cafe-public-subnet-b` | PublicSubnetBId | alb, compute |
| `cafe-vpclink-sg` | VpcLinkSecurityGroupId | alb |
| `cafe-alb-sg` | AlbSecurityGroupId | alb |
| `cafe-task-sg` | TaskSecurityGroupId | compute |

### cafe-data

| Export | Output | Imported by |
| --- | --- | --- |
| `cafe-menu-table-name` | MenuTableName | no stack (for people and scripts) |
| `cafe-menu-table-arn` | MenuTableArn | compute |
| `cafe-orders-table-name` | OrdersTableName | events |
| `cafe-orders-table-arn` | OrdersTableArn | compute, events |
| `cafe-orders-stream-arn` | OrdersStreamArn | events |
| `cafe-connections-table-name` | ConnectionsTableName | events |
| `cafe-connections-table-arn` | ConnectionsTableArn | events |
| `cafe-summaries-table-name` | SummariesTableName | events |
| `cafe-summaries-table-arn` | SummariesTableArn | compute, events |
| `cafe-code-bucket` | CodeBucketName | deploy.sh |
| `cafe-menu-table-parameter` | MenuTableParameterName | compute |
| `cafe-orders-table-parameter` | OrdersTableParameterName | compute |
| `cafe-connections-table-parameter` | ConnectionsTableParameterName | no stack (for people and scripts) |
| `cafe-summaries-table-parameter` | SummariesTableParameterName | compute |

### cafe-auth

| Export | Output | Imported by |
| --- | --- | --- |
| `cafe-user-pool-id` | UserPoolId | edge, events, pipeline |
| `cafe-user-pool-client-id` | UserPoolClientId | edge, events, pipeline |

### cafe-alb

| Export | Output | Imported by |
| --- | --- | --- |
| `cafe-alb-listener-arn` | ListenerArn | edge |
| `cafe-menu-tg-arn` | MenuTargetGroupArn | compute |
| `cafe-order-tg-arn` | OrderTargetGroupArn | compute |
| `cafe-alb-full-name` | LoadBalancerFullName | monitoring |
| `cafe-menu-tg-full-name` | MenuTargetGroupFullName | monitoring |
| `cafe-order-tg-full-name` | OrderTargetGroupFullName | monitoring |
| `cafe-vpclink-id` | VpcLinkId | edge |

### cafe-compute

| Export | Output | Imported by |
| --- | --- | --- |
| `cafe-cluster-name` | ClusterName | pipeline, monitoring |
| `cafe-ecs-execution-role-arn` | ExecutionRoleArn | pipeline |
| `cafe-menu-repo-uri` | MenuRepositoryUri | pipeline |
| `cafe-menu-repo-arn` | MenuRepositoryArn | pipeline |
| `cafe-menu-task-role-arn` | MenuTaskRoleArn | pipeline |
| `cafe-menu-service-name` | MenuServiceName | pipeline |
| `cafe-order-repo-uri` | OrderRepositoryUri | pipeline |
| `cafe-order-repo-arn` | OrderRepositoryArn | pipeline |
| `cafe-order-task-role-arn` | OrderTaskRoleArn | pipeline |
| `cafe-order-service-name` | OrderServiceName | pipeline |

### cafe-edge

| Export | Output | Imported by |
| --- | --- | --- |
| `cafe-cloudfront-url` | CloudFrontUrl | smoke.sh |
| `cafe-api-url` | ApiUrl | no stack (for people and scripts) |
| `cafe-api-id` | ApiId | monitoring |
| `cafe-site-bucket` | SiteBucketName | pipeline |
| `cafe-distribution-id` | DistributionId | pipeline |

### cafe-events

| Export | Output | Imported by |
| --- | --- | --- |
| `cafe-ws-url` | WebSocketUrl | pipeline |
| `cafe-notify-queue-name` | NotifyQueueName | monitoring |
| `cafe-notify-dlq-name` | DeadLetterQueueName | monitoring |
| `cafe-admin-topic-arn` | AdminTopicArn | monitoring |
| `cafe-fn-ws-authorizer` | AuthorizerFunctionName | monitoring |
| `cafe-fn-ws-connect` | ConnectFunctionName | monitoring |
| `cafe-fn-ws-disconnect` | DisconnectFunctionName | monitoring |
| `cafe-fn-notifier` | NotifierFunctionName | monitoring |
| `cafe-fn-summary` | SummaryFunctionName | monitoring |

### cafe-pipeline

| Export | Output | Imported by |
| --- | --- | --- |
| `cafe-pipeline-name` | PipelineName | no stack (for people and scripts) |
| `cafe-github-connection-arn` | ConnectionArn | deploy.sh |
| `cafe-artifact-bucket` | ArtifactBucketName | no stack (for people and scripts) |

### cafe-monitoring

Exports nothing.

## Security notes

- **IAM:** one role per service. No wildcard actions. A resource of `*` appears only for `ecr:GetAuthorizationToken`, `dynamodb:ListStreams`, `ecs:DescribeTaskDefinition`, `ecs:ListTasks` (limited to the cafe cluster by a condition) and, when X-Ray is on, the two X-Ray write actions. Each has a comment in the template. Some ARNs end in `*` where the last part is created at run time (log streams, connection ids, task ids, task definition revisions, objects in a cafe bucket).
- **Network:** no NAT Gateway. Tasks have public IPs for outbound HTTPS, and accept traffic only from the ALB security group. The ALB is internal and accepts only the VPC Link.
- **Sign-up:** the email attribute is immutable, so the domain check cannot be bypassed by changing it later. This setting cannot be altered without replacing the user pool.
- **WebSocket:** the token is in the query string, so the stage has no access or execution logging.
- **Encryption:** DynamoDB uses the AWS managed key, SQS and S3 use service-managed encryption. The SNS topic is not encrypted with `alias/aws/sns`, because CloudWatch alarms could not publish to it.

## Parameter Store

Standard tier `String` parameters, created by the stack that owns the value.

| Parameter | Stack | Read by |
| --- | --- | --- |
| `/cafe/tables/menu` | `cafe-data` | menu-service and order-service tasks |
| `/cafe/tables/orders` | `cafe-data` | order-service tasks |
| `/cafe/tables/connections` | `cafe-data` | nothing yet (for people and scripts) |
| `/cafe/tables/summaries` | `cafe-data` | order-service tasks |
| `/cafe/websocket/endpoint` | `cafe-events` | nothing yet (for people and scripts) |

ECS injects the values as environment variables through the task definition's `Secrets` / `ValueFrom`, using the execution role (`ssm:GetParameters` on `parameter/cafe/*` only). A changed value reaches a service only when new tasks start. The Lambdas still receive these values as CloudFormation environment variables.

## Audit trail

`cafe-trail` records management events in us-east-1, including global services such as IAM, into `cafe-trail-logs-<account>-us-east-1`. The bucket is encrypted, blocks public access and deletes logs after 30 days. The account is shared, so the trail also records what others do in it. It is deployed with `cafe-monitoring` (layer 5).

## Not in these templates

- **Lambda and stack updates through the pipeline:** the pipeline deploys the services and the frontend. Lambdas and templates are deployed with `scripts/deploy.sh`.
