#!/usr/bin/env node
'use strict';

/**
 * After a teardown: is anything of this project left? Reads only.
 *   node scripts/check-leftovers.js
 * Looks for names starting with cafe- (or paths containing it). The cafe-budgets
 * stack and its two budgets are expected. Exit code 1 means something is left.
 */
const { execFileSync } = require('node:child_process');

const aws = (...args) => {
  const out = execFileSync('aws', [...args, '--region', 'us-east-1', '--output', 'json'], { encoding: 'utf8', maxBuffer: 50e6 });
  return out.trim() ? JSON.parse(out) : null;
};
const ours = (name) => typeof name === 'string' && /(^|[/:])cafe[-/]/.test(name);
let left = 0;
let looked = 0;

function look(label, names, expected = []) {
  looked += 1;
  const found = names().filter((n) => !expected.includes(n));
  left += found.length;
  console.log(`${found.length ? 'LEFT' : 'none'}  ${label}${found.length ? `: ${found.join(', ')}` : ''}`);
}
const q = (query, ...args) => aws(...args, '--query', query) ?? [];

console.log(`Left over check, ${new Date().toISOString()}`);
look('CloudFormation stacks', () => q("StackSummaries[?StackStatus!='DELETE_COMPLETE'].StackName", 'cloudformation', 'list-stacks').filter(ours), ['cafe-budgets']);
look('DynamoDB tables', () => q('TableNames', 'dynamodb', 'list-tables').filter(ours));
look('S3 buckets', () => q('Buckets[].Name', 's3api', 'list-buckets').filter(ours));
look('ECR repositories', () => q('repositories[].repositoryName', 'ecr', 'describe-repositories').filter(ours));
look('ECS clusters', () => q('clusterArns', 'ecs', 'list-clusters').filter(ours));
for (const status of ['ACTIVE', 'INACTIVE']) {
  look(`ECS task definitions (${status})`, () => q('taskDefinitionArns', 'ecs', 'list-task-definitions', '--status', status).filter(ours));
}
look('auto scaling targets', () => q('ScalableTargets[].ResourceId', 'application-autoscaling', 'describe-scalable-targets', '--service-namespace', 'ecs').filter(ours));
look('load balancers', () => q('LoadBalancers[].LoadBalancerName', 'elbv2', 'describe-load-balancers').filter(ours));
look('target groups', () => q('TargetGroups[].TargetGroupName', 'elbv2', 'describe-target-groups').filter(ours));
const tagged = ['--filters', 'Name=tag:Project,Values=cafe'];
look('VPCs', () => q('Vpcs[].VpcId', 'ec2', 'describe-vpcs', ...tagged));
look('subnets', () => q('Subnets[].SubnetId', 'ec2', 'describe-subnets', ...tagged));
look('internet gateways', () => q('InternetGateways[].InternetGatewayId', 'ec2', 'describe-internet-gateways', ...tagged));
look('route tables', () => q('RouteTables[].RouteTableId', 'ec2', 'describe-route-tables', ...tagged));
look('security groups', () => q('SecurityGroups[].GroupName', 'ec2', 'describe-security-groups').filter(ours));
look('API Gateway APIs', () => q('Items[].Name', 'apigatewayv2', 'get-apis').filter(ours));
look('VPC links', () => q("Items[?VpcLinkStatus!='DELETING'].Name", 'apigatewayv2', 'get-vpc-links').filter(ours));
look('Cognito user pools', () => q('UserPools[].Name', 'cognito-idp', 'list-user-pools', '--max-results', '60').filter(ours));
look('Lambda functions', () => q('Functions[].FunctionName', 'lambda', 'list-functions').filter(ours));
look('Lambda event sources', () => q('EventSourceMappings[].FunctionArn', 'lambda', 'list-event-source-mappings').filter((a) => /function:cafe-/.test(a)));
look('SQS queues', () => (aws('sqs', 'list-queues', '--queue-name-prefix', 'cafe-')?.QueueUrls ?? []));
look('SNS topics', () => q('Topics[].TopicArn', 'sns', 'list-topics').filter(ours));
look('EventBridge pipes', () => q('Pipes[].Name', 'pipes', 'list-pipes').filter(ours));
look('Scheduler groups', () => q("ScheduleGroups[?State!='DELETING'].Name", 'scheduler', 'list-schedule-groups').filter(ours));
look('CodeBuild projects', () => q('projects', 'codebuild', 'list-projects').filter(ours));
look('pipelines', () => q('pipelines[].name', 'codepipeline', 'list-pipelines').filter(ours));
look('GitHub connections', () => q('Connections[].ConnectionName', 'codeconnections', 'list-connections').filter(ours));
look('CloudTrail trails', () => q('trailList[].Name', 'cloudtrail', 'describe-trails').filter(ours));
look('Parameter Store parameters', () => q('Parameters[].Name', 'ssm', 'get-parameters-by-path', '--path', '/cafe/', '--recursive'));
look('log groups', () => q('logGroups[].logGroupName', 'logs', 'describe-log-groups').filter((n) => n.includes('cafe-')));
look('CloudWatch alarms', () => q('MetricAlarms[].AlarmName', 'cloudwatch', 'describe-alarms').filter((n) => n.includes('cafe-')));
look('dashboards', () => q('DashboardEntries[].DashboardName', 'cloudwatch', 'list-dashboards').filter(ours));
look('IAM roles', () => q('Roles[].RoleName', 'iam', 'list-roles').filter(ours));
look('CloudFront distributions', () => (q('DistributionList.Items[].Comment', 'cloudfront', 'list-distributions') || []).filter(ours));
look('CloudFront origin access controls', () => (q('OriginAccessControlList.Items[].Name', 'cloudfront', 'list-origin-access-controls') || []).filter(ours));
look('CloudFront response header policies', () => (q('ResponseHeadersPolicyList.Items[].ResponseHeadersPolicy.ResponseHeadersPolicyConfig.Name', 'cloudfront', 'list-response-headers-policies', '--type', 'custom') || []).filter(ours));

look('CloudFront functions', () => (q('FunctionList.Items[].Name', 'cloudfront', 'list-functions') || []).filter(ours));

const account = aws('sts', 'get-caller-identity').Account;
const budgets = (aws('budgets', 'describe-budgets', '--account-id', account)?.Budgets ?? []).map((b) => b.BudgetName).filter(ours);
console.log(`kept  budgets (expected): ${budgets.join(', ')}`);
// The tagging index can lag by a long way, so this list is for information only.
const arns = q('ResourceTagMappingList[].ResourceARN', 'resourcegroupstaggingapi', 'get-resources', '--tag-filters', 'Key=Project,Values=cafe');
console.log(`info  the tagging index still lists ${arns.length} ARN(s) tagged Project=cafe:`);
for (const arn of arns) console.log(`        ${arn.replaceAll(account, '<account>')}`);
console.log(`\n${looked} kinds of resource checked, ${left} left over`);
process.exit(left ? 1 : 0);
