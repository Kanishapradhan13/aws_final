#!/usr/bin/env node
'use strict';

/**
 * Security check of the deployed cafe stacks. Reads only: it changes nothing.
 *   node scripts/security-check.js
 * Prints PASS for a control that holds, FINDING for a weakness (fixed later or
 * accepted, see docs/SECURITY.md) and FAIL for a control that should hold and
 * does not. Exit code 1 means at least one FAIL. Needs curl, dig, git, Docker.
 */
const { execFileSync, spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const REGION = 'us-east-1';
const count = { PASS: 0, FINDING: 0, FAIL: 0 };
const say = (kind, text) => { count[kind] += 1; console.log(`${kind.padEnd(8)}${text}`); };
const check = (ok, text) => say(ok ? 'PASS' : 'FAIL', text);
const finding = (text) => say('FINDING', text);
const info = (text) => console.log(`        ${text}`);
const section = (title) => console.log(`\n== ${title}`);

const aws = (...args) => {
  const out = execFileSync('aws', [...args, '--region', REGION, '--output', 'json'], { encoding: 'utf8', maxBuffer: 30e6 });
  return out.trim() ? JSON.parse(out) : null;
};
const tryAws = (...args) => {
  const r = spawnSync('aws', [...args, '--region', REGION, '--output', 'json'], { encoding: 'utf8' });
  return r.status === 0 ? { data: r.stdout.trim() ? JSON.parse(r.stdout) : null } : { error: r.stderr.trim() };
};
const exported = (name) => aws('cloudformation', 'list-exports', '--query', `Exports[?Name=='${name}'].Value | [0]`);
/** HTTP status from curl; "000" means no connection could be made. */
const http = (url, ...extra) => spawnSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '8', ...extra, url], { encoding: 'utf8' }).stdout;
const list = (value) => (Array.isArray(value) ? value : [value]);

const account = aws('sts', 'get-caller-identity').Account;
const site = exported('cafe-cloudfront-url');
const vpcId = exported('cafe-vpc-id');
const apiUrl = exported('cafe-api-url');
const wsUrl = exported('cafe-ws-url');
const distId = exported('cafe-distribution-id');
console.log(`Security check, ${new Date().toISOString()}\nSite ${site}`);

section('Network: the only way in is CloudFront and API Gateway');
const alb = aws('elbv2', 'describe-load-balancers', '--names', 'cafe-alb').LoadBalancers[0];
check(alb.Scheme === 'internal', `the load balancer is ${alb.Scheme}`);
const albNics = aws('ec2', 'describe-network-interfaces', '--filters', 'Name=description,Values=ELB app/cafe-alb/*').NetworkInterfaces;
check(albNics.length > 0 && albNics.every((n) => !n.Association?.PublicIp), `its ${albNics.length} network interfaces have no public address`);
// A public resolver: some home routers drop answers that contain private addresses.
const albIps = execFileSync('dig', ['+short', '@8.8.8.8', alb.DNSName], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
check(albIps.length > 0 && albIps.every((ip) => /^10\./.test(ip)), `its DNS name resolves only to private addresses: ${albIps.join(', ')}`);
let code = http(`http://${alb.DNSName}/api/menu`);
check(code === '000', `request to the load balancer from the internet: ${code} (no connection)`);
const taskArns = aws('ecs', 'list-tasks', '--cluster', 'cafe-cluster').taskArns;
const tasks = taskArns.length ? aws('ecs', 'describe-tasks', '--cluster', 'cafe-cluster', '--tasks', ...taskArns).tasks : [];
check(tasks.length > 0, `${tasks.length} running task(s) to test`);
for (const task of tasks) {
  const eni = task.attachments[0].details.find((d) => d.name === 'networkInterfaceId').value;
  const nic = aws('ec2', 'describe-network-interfaces', '--network-interface-ids', eni).NetworkInterfaces[0];
  const ip = nic.Association?.PublicIp;
  const codes = [3000, 80, 443, 22].map((port) => `${port}:${http(`http://${ip}:${port}/health`)}`);
  check(codes.every((c) => c.endsWith(':000')), `${task.group.replace('service:', '')} task public address ${ip} refuses ports ${codes.join(' ')}`);
}
code = http(`${site}/api/menu`);
check(code === '401', `control: the intended path answers (${code} without a token)`);

section('Security groups');
const groups = aws('ec2', 'describe-security-groups', '--filters', `Name=vpc-id,Values=${vpcId}`).SecurityGroups;
const named = Object.fromEntries(groups.map((g) => [g.GroupName, g]));
const rules = (perms) => perms.flatMap((p) => [
  ...p.UserIdGroupPairs.map((g) => `${p.FromPort}<>${groups.find((x) => x.GroupId === g.GroupId)?.GroupName}`),
  ...[...p.IpRanges.map((r) => r.CidrIp), ...p.Ipv6Ranges.map((r) => r.CidrIpv6)].map((c) => `${p.FromPort ?? 'all'}<>${c}`),
]);
for (const name of ['cafe-vpclink-sg', 'cafe-alb-sg', 'cafe-task-sg']) {
  info(`${name}: in [${rules(named[name].IpPermissions).join(', ') || 'none'}]  out [${rules(named[name].IpPermissionsEgress).join(', ')}]`);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
check(same(rules(named['cafe-vpclink-sg'].IpPermissions), []), 'VPC Link group accepts nothing');
check(same(rules(named['cafe-vpclink-sg'].IpPermissionsEgress), ['80<>cafe-alb-sg']), 'VPC Link group can only reach the load balancer on 80');
check(same(rules(named['cafe-alb-sg'].IpPermissions), ['80<>cafe-vpclink-sg']), 'load balancer accepts only the VPC Link on 80');
check(same(rules(named['cafe-alb-sg'].IpPermissionsEgress), ['3000<>cafe-task-sg']), 'load balancer can only reach the tasks on 3000');
check(same(rules(named['cafe-task-sg'].IpPermissions), ['3000<>cafe-alb-sg']), 'tasks accept only the load balancer on 3000');
check(same(rules(named['cafe-task-sg'].IpPermissionsEgress), ['443<>0.0.0.0/0']), 'tasks can only send HTTPS (needed to reach AWS without a NAT Gateway)');
const nics = aws('ec2', 'describe-network-interfaces', '--filters', `Name=vpc-id,Values=${vpcId}`).NetworkInterfaces;
const usingDefault = nics.filter((n) => n.Groups.some((g) => g.GroupName === 'default'));
check(usingDefault.length === 0, `nothing uses the VPC default security group (${nics.length} network interfaces checked)`);
if (named.default?.IpPermissions.length) finding('the VPC default security group keeps its AWS default rules; it is unused');
const flow = aws('ec2', 'describe-flow-logs', '--filter', `Name=resource-id,Values=${vpcId}`).FlowLogs;
if (!flow.length) finding('no VPC flow logs');

section('API Gateway and CloudFront');
const apiId = exported('cafe-api-id');
const routes = aws('apigatewayv2', 'get-routes', '--api-id', apiId).Items;
check(routes.every((r) => r.AuthorizationType === 'JWT'), `every HTTP route needs a JWT: ${routes.map((r) => `${r.RouteKey} (${r.AuthorizationType})`).join(', ')}`);
const forged = `${Buffer.from('{"alg":"RS256"}').toString('base64url')}.${Buffer.from('{"sub":"x","cognito:groups":["staff"]}').toString('base64url')}.AAAA`;
code = http(`${site}/api/orders`, '-H', `authorization: Bearer ${forged}`);
check(code === '401', `a forged staff token is refused (${code})`);
code = http(`${apiUrl}/api/menu`);
check(code === '401', `the API's own address also needs a token (${code})`);
finding('the HTTP API address is reachable without CloudFront (authorisation and throttling still apply)');
const wsRoutes = aws('apigatewayv2', 'get-routes', '--api-id', new URL(wsUrl).hostname.split('.')[0]).Items;
check(wsRoutes.find((r) => r.RouteKey === '$connect').AuthorizationType === 'CUSTOM', 'WebSocket $connect uses the Lambda authorizer');
const stage = aws('apigatewayv2', 'get-stage', '--api-id', new URL(wsUrl).hostname.split('.')[0], '--stage-name', 'prod');
check(!stage.AccessLogSettings && stage.DefaultRouteSettings.LoggingLevel === 'OFF' && !stage.DefaultRouteSettings.DataTraceEnabled, 'WebSocket logging is off, so tokens in the query string are not logged');
finding('the WebSocket token travels in the query string (browsers cannot set headers on a WebSocket)');
const dist = aws('cloudfront', 'get-distribution', '--id', distId).Distribution.DistributionConfig;
// The API takes HTTPS only. Static files, the menu photos included, redirect.
check(dist.DefaultCacheBehavior.ViewerProtocolPolicy === 'redirect-to-https' && dist.CacheBehaviors.Items.every((b) => b.ViewerProtocolPolicy === (b.PathPattern === '/api/*' ? 'https-only' : 'redirect-to-https')), 'CloudFront redirects HTTP to HTTPS for the site and menu photos and allows only HTTPS for the API');
code = http(site.replace('https:', 'http:'));
check(code === '301', `plain HTTP is redirected (${code})`);
if (dist.ViewerCertificate.CloudFrontDefaultCertificate) finding(`default CloudFront certificate, so the minimum TLS version is ${dist.ViewerCertificate.MinimumProtocolVersion}`);
const headers = spawnSync('curl', ['-sI', '--max-time', '15', site], { encoding: 'utf8' }).stdout.toLowerCase();
const missing = ['strict-transport-security', 'content-security-policy', 'x-content-type-options', 'x-frame-options'].filter((h) => !headers.includes(`${h}:`));
check(missing.length === 0, missing.length ? `the site sends no ${missing.join(', ')} header` : 'the site sends HSTS, content security policy, content type and frame headers');
const apiHeaders = spawnSync('curl', ['-sI', '--max-time', '15', `${site}/api/menu`], { encoding: 'utf8' }).stdout.toLowerCase();
check(apiHeaders.includes('strict-transport-security:') && apiHeaders.includes('x-content-type-options:'), 'API responses carry the headers too');
if (!dist.WebACLId) finding('no AWS WAF web ACL');

section('S3 buckets');
const buckets = aws('s3api', 'list-buckets').Buckets.map((b) => b.Name).filter((n) => n.startsWith('cafe-'));
for (const bucket of buckets) {
  const block = aws('s3api', 'get-public-access-block', '--bucket', bucket).PublicAccessBlockConfiguration;
  const status = tryAws('s3api', 'get-bucket-policy-status', '--bucket', bucket);
  const isPublic = status.data?.PolicyStatus.IsPublic === true;
  const enc = aws('s3api', 'get-bucket-encryption', '--bucket', bucket).ServerSideEncryptionConfiguration.Rules[0].ApplyServerSideEncryptionByDefault.SSEAlgorithm;
  const own = aws('s3api', 'get-bucket-ownership-controls', '--bucket', bucket).OwnershipControls.Rules[0].ObjectOwnership;
  check(Object.values(block).every(Boolean) && !isPublic, `${bucket.replace(account, '<account>')}: all public access blocked, policy not public`);
  check(Boolean(enc) && own === 'BucketOwnerEnforced', `  encrypted (${enc}), ACLs disabled (${own})`);
  const policy = tryAws('s3api', 'get-bucket-policy', '--bucket', bucket);
  const statements = policy.data ? JSON.parse(policy.data.Policy).Statement : [];
  const refusesHttp = statements.some((s) => s.Effect === 'Deny' && s.Principal === '*'
    && s.Condition?.Bool?.['aws:SecureTransport'] === 'false' && list(s.Action).includes('s3:GetObject')
    && list(s.Action).includes('s3:PutObject') && list(s.Resource).some((r) => r.endsWith('/*')));
  check(refusesHttp, '  the policy refuses requests that are not HTTPS');
}
const siteBucket = exported('cafe-site-bucket');
const sitePolicy = JSON.parse(aws('s3api', 'get-bucket-policy', '--bucket', siteBucket).Policy).Statement.filter((s) => s.Effect === 'Allow');
check(sitePolicy.length === 1 && sitePolicy[0].Principal.Service === 'cloudfront.amazonaws.com'
  && sitePolicy[0].Condition.StringEquals['AWS:SourceArn'].endsWith(`distribution/${distId}`) && sitePolicy[0].Action === 's3:GetObject',
'site bucket policy allows only s3:GetObject by this CloudFront distribution');
const direct = http(`https://${siteBucket}.s3.${REGION}.amazonaws.com/index.html`);
check(direct === '403', `reading the site bucket directly: ${direct}`);
const viaCdn = http(`${site}/index.html`);
check(viaCdn === '200', `the same file through CloudFront: ${viaCdn}`);

section('IAM roles named cafe-');
const ALLOWED_STAR = new Set(['ecr:GetAuthorizationToken', 'dynamodb:ListStreams', 'ecs:DescribeTaskDefinition', 'ecs:ListTasks', 'xray:PutTraceSegments', 'xray:PutTelemetryRecords']);
const roles = aws('iam', 'list-roles').Roles.filter((r) => r.RoleName.startsWith('cafe-'));
const validator = { ERROR: 0, SECURITY_WARNING: 0, WARNING: 0, SUGGESTION: 0 };
const notes = [];
for (const role of roles) {
  const managed = aws('iam', 'list-attached-role-policies', '--role-name', role.RoleName).AttachedPolicies;
  const trust = role.AssumeRolePolicyDocument.Statement;
  const problems = managed.map((p) => `managed policy ${p.PolicyName}`);
  if (!trust.every((s) => s.Principal.Service && !String(s.Principal.Service).includes('*'))) problems.push('trusts more than an AWS service');
  const stars = [];
  const wild = [];
  for (const name of aws('iam', 'list-role-policies', '--role-name', role.RoleName).PolicyNames) {
    const document = aws('iam', 'get-role-policy', '--role-name', role.RoleName, '--policy-name', name).PolicyDocument;
    for (const s of list(document.Statement)) {
      for (const action of list(s.Action ?? [])) {
        if (action.includes('*')) problems.push(`wildcard action ${action}`);
        for (const resource of list(s.Resource)) {
          if (resource === '*') {
            stars.push(`${action}${s.Condition ? ' (with condition)' : ''}`);
            if (!ALLOWED_STAR.has(action)) problems.push(`${action} on "*"`);
          } else if (resource.includes('*')) wild.push(resource.replaceAll(account, '<account>'));
        }
      }
      if (s.NotAction || s.NotResource) problems.push('uses NotAction or NotResource');
    }
    const result = aws('accessanalyzer', 'validate-policy', '--policy-type', 'IDENTITY_POLICY', '--policy-document', JSON.stringify(document));
    for (const f of result.findings) { validator[f.findingType] += 1; notes.push(`${role.RoleName}: ${f.findingType} ${f.issueCode}`); }
  }
  check(problems.length === 0, `${role.RoleName}${problems.length ? `: ${problems.join('; ')}` : ''}`);
  if (stars.length) info(`Resource "*": ${stars.join(', ')}`);
  for (const w of [...new Set(wild)]) info(`ends in a wildcard: ${w}`);
}
info(`${roles.length} roles. IAM Access Analyzer policy validation: ${JSON.stringify(validator)}`);
for (const n of notes) info(n);
check(validator.ERROR === 0 && validator.SECURITY_WARNING === 0, 'Access Analyzer reports no errors or security warnings');
for (const fn of aws('lambda', 'list-functions').Functions.map((f) => f.FunctionName).filter((n) => n.startsWith('cafe-'))) {
  const policy = tryAws('lambda', 'get-policy', '--function-name', fn);
  if (!policy.data) continue;
  const open = JSON.parse(policy.data.Policy).Statement.filter((s) => !s.Condition?.ArnLike?.['AWS:SourceArn']);
  check(open.length === 0, `${fn}: every invoke permission is limited to a source ARN`);
}

section('Encryption');
for (const table of ['cafe-menu', 'cafe-orders', 'cafe-connections', 'cafe-summaries']) {
  const sse = aws('dynamodb', 'describe-table', '--table-name', table).Table.SSEDescription;
  check(sse?.Status === 'ENABLED', `${table}: encrypted with ${sse?.SSEType} (AWS managed key)`);
  const pitr = aws('dynamodb', 'describe-continuous-backups', '--table-name', table).ContinuousBackupsDescription.PointInTimeRecoveryDescription.PointInTimeRecoveryStatus;
  if (pitr !== 'ENABLED') info(`point in time recovery ${pitr}`);
}
finding('no point in time recovery on the tables');
for (const queue of ['cafe-notify.fifo', 'cafe-notify-dlq.fifo']) {
  const url = aws('sqs', 'get-queue-url', '--queue-name', queue).QueueUrl;
  const a = aws('sqs', 'get-queue-attributes', '--queue-url', url, '--attribute-names', 'All').Attributes;
  check(a.SqsManagedSseEnabled === 'true', `${queue}: SQS managed encryption`);
}
for (const repo of ['cafe-menu-service', 'cafe-order-service']) {
  const r = aws('ecr', 'describe-repositories', '--repository-names', repo).repositories[0];
  check(Boolean(r.encryptionConfiguration.encryptionType) && r.imageScanningConfiguration.scanOnPush, `${repo}: encrypted (${r.encryptionConfiguration.encryptionType}), scan on push`);
  if (r.imageTagMutability === 'MUTABLE') info('image tags are mutable');
}
finding('ECR image tags are mutable');
const topic = aws('sns', 'list-topics').Topics.map((t) => t.TopicArn).find((a) => a.endsWith(':cafe-admin'));
if (!aws('sns', 'get-topic-attributes', '--topic-arn', topic).Attributes.KmsMasterKeyId) finding('the SNS topic cafe-admin is not encrypted at rest with KMS');

section('Audit trail');
const status = aws('cloudtrail', 'get-trail-status', '--name', 'cafe-trail');
const trail = aws('cloudtrail', 'describe-trails', '--trail-name-list', 'cafe-trail').trailList[0];
const age = (Date.now() - new Date(status.LatestDeliveryTime).getTime()) / 60000;
check(status.IsLogging && !status.LatestDeliveryError, 'cafe-trail is logging with no delivery error');
check(age < 30, `latest log file delivered ${age.toFixed(0)} minute(s) ago`);
check(trail.LogFileValidationEnabled, 'log file validation is on');
const validate = spawnSync('aws', ['cloudtrail', 'validate-logs', '--region', REGION, '--trail-arn', trail.TrailARN,
  '--start-time', new Date(Date.now() - 24 * 3600e3).toISOString()], { encoding: 'utf8' });
const lines = validate.stdout.split('\n').filter((l) => /valid|INVALID|requested/i.test(l));
for (const l of lines) info(l.trim().replaceAll(account, '<account>'));
check(validate.status === 0 && !/INVALID/.test(validate.stdout), 'log file integrity validation found nothing invalid');
if (!trail.IsMultiRegionTrail) finding('the trail covers us-east-1 only');
if (!trail.KmsKeyId) finding('trail logs use S3 managed encryption, not a customer KMS key');

section('Secrets');
const scan = spawnSync('docker', ['run', '--rm', '-v', `${ROOT}:/repo:ro`, 'zricethezav/gitleaks:latest', 'git', '/repo', '--redact', '--no-banner',
  '--report-format', 'json', '--report-path', '-', '--log-level', 'info'], { encoding: 'utf8', maxBuffer: 30e6 });
// eslint-disable-next-line no-control-regex
info(scan.stderr.trim().split('\n').slice(-3).join(' | ').replace(/\u001b\[[0-9;]*m/g, ''));
let leaks = null;
try { leaks = JSON.parse(scan.stdout.slice(scan.stdout.indexOf('['))); } catch { /* reported below */ }
check(Array.isArray(leaks) && leaks.length === 0 && scan.status === 0, `gitleaks over the whole git history: ${leaks ? leaks.length : 'could not run'} leak(s)`);
for (const l of leaks ?? []) info(`${l.RuleID} ${l.File}:${l.StartLine} commit ${l.Commit.slice(0, 7)}`);
const history = execFileSync('git', ['log', '--all', '-p', '--no-color'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 200e6 });
const identifiers = {
  'AWS account id': account,
  'Cognito user pool id': exported('cafe-user-pool-id'),
  'Cognito client id': exported('cafe-user-pool-client-id'),
};
for (const [label, value] of Object.entries(identifiers)) {
  if (history.includes(value)) finding(`the ${label} appears in the public git history (an identifier, not a secret)`);
  else say('PASS', `the ${label} does not appear in git history`);
}
const admin = aws('sns', 'list-subscriptions-by-topic', '--topic-arn', topic).Subscriptions.map((s) => s.Endpoint);
check(admin.every((e) => !history.includes(e)), 'the admin alert email address is not in git history');
const secretName = /pass|secret|token|key|credential/i;
for (const fn of aws('lambda', 'list-functions').Functions.filter((f) => f.FunctionName.startsWith('cafe-'))) {
  const keys = Object.keys(fn.Environment?.Variables ?? {});
  check(!keys.some((k) => secretName.test(k)), `${fn.FunctionName} environment: ${keys.join(', ')}`);
}
for (const family of ['cafe-menu', 'cafe-order']) {
  const c = aws('ecs', 'describe-task-definition', '--task-definition', family).taskDefinition.containerDefinitions[0];
  const names = [...(c.environment ?? []), ...(c.secrets ?? [])].map((e) => e.name);
  check(!names.some((n) => secretName.test(n)) && !names.includes('AUTH_MODE'), `${family} environment: ${names.join(', ')} (no AUTH_MODE, so real token mode)`);
  check(c.readonlyRootFilesystem === true && c.mountPoints?.some((m) => m.containerPath === '/tmp'), `${family}: read only root filesystem, writable /tmp`);
}
for (const project of aws('codebuild', 'batch-get-projects', '--names', 'cafe-build', 'cafe-frontend-deploy').projects) {
  const keys = project.environment.environmentVariables.map((v) => v.name);
  check(!keys.some((k) => secretName.test(k)), `${project.name} environment: ${keys.join(', ')}`);
}

section('Sign in');
const pool = aws('cognito-idp', 'describe-user-pool', '--user-pool-id', identifiers['Cognito user pool id']).UserPool;
check(pool.SchemaAttributes.find((a) => a.Name === 'email').Mutable === false, 'the email attribute cannot be changed');
check(Boolean(pool.LambdaConfig.PreSignUp), 'the college domain check runs before sign-up');
const client = aws('cognito-idp', 'describe-user-pool-client', '--user-pool-id', pool.Id, '--client-id', identifiers['Cognito client id']).UserPoolClient;
check(client.PreventUserExistenceErrors === 'ENABLED', 'sign-in errors do not reveal whether an account exists');
info(`password policy: ${JSON.stringify(pool.Policies.PasswordPolicy)}`);
if (pool.MfaConfiguration === 'OFF') finding('no multi factor authentication, including for staff accounts');

section('Container images');
for (const repo of ['cafe-menu-service', 'cafe-order-service']) {
  const images = aws('ecr', 'describe-images', '--repository-name', repo).imageDetails.sort((a, b) => b.imagePushedAt.localeCompare(a.imagePushedAt));
  const scanned = aws('ecr', 'describe-image-scan-findings', '--repository-name', repo, '--image-id', `imageDigest=${images[0].imageDigest}`);
  const counts = scanned.imageScanFindings.findingSeverityCounts ?? {};
  check(scanned.imageScanStatus.status === 'COMPLETE' && !counts.CRITICAL && !counts.HIGH, `${repo} newest image: ${JSON.stringify(counts)}`);
}

console.log(`\nResult: ${count.PASS} passed, ${count.FINDING} findings, ${count.FAIL} failed`);
process.exit(count.FAIL ? 1 : 0);
