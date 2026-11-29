'use strict';
/**
 * Dark terminal images of the key command line proofs. Live ones run read only
 * AWS commands and save the text beside the other evidence; the rest are taken
 * from saved evidence. Account ids and email addresses are masked.
 *   node docs/screenshots/tools/terminals.js <evidence stamp>
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '..');
const EVIDENCE = path.join(__dirname, '../../evidence');
const STAMP = process.argv[2];
if (!STAMP) throw new Error('give the evidence stamp');

const mask = (s) => s
  .replace(/\d{12}/g, '<account>')
  .replace(/us-east-1_[A-Za-z0-9]{9}/g, '<user-pool-id>')
  .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>');
const aws = (...args) => execFileSync('aws', [...args, '--region', 'us-east-1'], { encoding: 'utf8' }).trimEnd();

/** Lines of one saved evidence file that match, in order. */
function saved(phase, name, keep) {
  const dir = path.join(EVIDENCE, phase);
  const file = fs.readdirSync(dir).filter((f) => f.endsWith(`-${name}.txt`)).sort().at(-1);
  if (!file) throw new Error(`no ${name} in ${phase}`);
  const all = fs.readFileSync(path.join(dir, file), 'utf8').split('\n');
  return { source: `docs/evidence/${phase}/${file}`, text: keep ? keep(all).join('\n') : all.join('\n') };
}

/** Run read only commands, save the output as evidence and return it. */
function live(name, commands) {
  const parts = commands.map(([title, args]) => `$ aws ${title}\n${aws(...args)}`);
  const text = mask(parts.join('\n\n'));
  const file = `${STAMP}-${name}.txt`;
  fs.writeFileSync(path.join(EVIDENCE, 'phase-d2b', file), `${new Date().toISOString()} (read only)\n${text}\n`);
  return { source: `docs/evidence/phase-d2b/${file}`, text };
}

const between = (from, count) => (all) => all.slice(all.findIndex((l) => l.includes(from)), all.findIndex((l) => l.includes(from)) + count);
const matching = (re) => (all) => all.filter((l) => re.test(l));

function shots() {
  const groups = JSON.parse(aws('elbv2', 'describe-target-groups', '--names', 'cafe-menu-tg', 'cafe-order-tg', '--output', 'json')).TargetGroups;
  const execution = aws('codepipeline', 'list-pipeline-executions', '--pipeline-name', 'cafe-pipeline', '--max-items', '1',
    '--query', 'pipelineExecutionSummaries[0].pipelineExecutionId', '--output', 'text').split('\n')[0];
  return [
    ['50-cli-stack-statuses', 'CloudFormation stacks', live('stack-statuses', [
      ['cloudformation describe-stacks (cafe- only)', ['cloudformation', 'describe-stacks', '--query', "sort_by(Stacks[?starts_with(StackName,'cafe-')],&StackName)[].{Stack:StackName,Status:StackStatus}", '--output', 'table']],
    ])],
    ['51-cli-healthy-targets', 'Load balancer targets and ECS services', live('healthy-targets', [
      ...groups.map((g) => [`elbv2 describe-target-health (${g.TargetGroupName})`, ['elbv2', 'describe-target-health', '--target-group-arn', g.TargetGroupArn, '--query', 'TargetHealthDescriptions[].{Address:Target.Id,Port:Target.Port,Zone:Target.AvailabilityZone,State:TargetHealth.State}', '--output', 'table']]),
      ['ecs describe-services', ['ecs', 'describe-services', '--cluster', 'cafe-cluster', '--services', 'cafe-menu-service', 'cafe-order-service', '--query', 'services[].{Service:serviceName,Desired:desiredCount,Running:runningCount,Rollout:deployments[0].rolloutState}', '--output', 'table']],
    ])],
    ['52-cli-websocket-timing', 'WebSocket test after the rebuild', saved('phase-d2a', 'rebuild-websocket', matching(/^(PASS|FAIL|==|Result| {6}\d\d:)/))],
    ['53-cli-dead-letter-test', 'Poisoned message to the dead letter queue and its alarm', saved('phase-c3', 'poison-message-to-dlq-and-alarm', (all) => [
      ...all.slice(1, 6), '   ...', ...all.filter((l) => /queue 0\/0, dead letter queue 1\/0|message failed|cafe-dlq-messages is ALARM|Threshold Crossed|Successfully executed|deleted; queue|cafe-dlq-messages is OK/.test(l))
        // Only the first line of each alarm state is kept.
        .filter((l, i, a) => !/messages is (OK|ALARM)/.test(l) || l.split(' is ')[1] !== a[i - 1]?.split(' is ')[1])
        .map((l) => l.slice(0, 150)),
    ])],
    ['54-cli-summary-result', 'Daily summary run, totals compared with an independent query', saved('phase-c4', 'summary-run-1-row-and-publish', (all) => [
      ...between('scripts/deploy.sh layer4', 6)(all), '', ...between('== compare with the totals', 6)(all), '', ...between('== message text', 12)(all),
    ])],
    ['55-cli-pipeline-stages', 'Latest pipeline run', live('pipeline-stages', [
      ['codepipeline list-action-executions (latest run)', ['codepipeline', 'list-action-executions', '--pipeline-name', 'cafe-pipeline', '--filter', `pipelineExecutionId=${execution}`, '--query', 'reverse(actionExecutionDetails)[].{Stage:stageName,Action:actionName,Status:status,Started:startTime}', '--output', 'table']],
      ['codepipeline get-pipeline-execution', ['codepipeline', 'get-pipeline-execution', '--pipeline-name', 'cafe-pipeline', '--pipeline-execution-id', execution, '--query', 'pipelineExecution.{Status:status,Commit:artifactRevisions[0].revisionId}', '--output', 'table']],
    ])],
    ['56-cli-alarms', 'CloudWatch alarms', live('alarms', [
      ['cloudwatch describe-alarms --alarm-name-prefix cafe-', ['cloudwatch', 'describe-alarms', '--alarm-name-prefix', 'cafe-', '--query', 'MetricAlarms[].{Alarm:AlarmName,State:StateValue}', '--output', 'table']],
    ])],
    ['57-cli-api-routes-and-stages', 'API Gateway routes and stages', live('api-routes-and-stages', apiCommands())],
    ['58-cli-delete-and-rebuild', 'Delete and rebuild', saved('phase-d2a', 'rebuild-deploy-all', matching(/Rebuild from code|CREATE_COMPLETE|failed events|Done in|Seeded|site:/))],
  ];
}

function apiCommands() {
  const apis = JSON.parse(aws('apigatewayv2', 'get-apis', '--query', "Items[?starts_with(Name,'cafe-')].{id:ApiId,name:Name}", '--output', 'json'));
  return apis.flatMap(({ id, name }) => [
    [`apigatewayv2 get-routes (${name})`, ['apigatewayv2', 'get-routes', '--api-id', id, '--query', 'Items[].{Route:RouteKey,Authorization:AuthorizationType}', '--output', 'table']],
    [`apigatewayv2 get-stages (${name})`, ['apigatewayv2', 'get-stages', '--api-id', id, '--query', 'Items[].{Stage:StageName,Rate:DefaultRouteSettings.ThrottlingRateLimit,Burst:DefaultRouteSettings.ThrottlingBurstLimit}', '--output', 'table']],
  ]);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const colour = (line) => {
  const html = esc(line);
  if (/^\$ /.test(line) || /^==/.test(line)) return `<span class="cmd">${html}</span>`;
  return html.replace(/\b(PASS|Succeeded|SUCCEEDED|healthy|CREATE_COMPLETE|UPDATE_COMPLETE|COMPLETED|OK)\b/g, '<span class="ok">$1</span>')
    .replace(/\b(FAIL|ALARM|Failed)\b/g, '<span class="bad">$1</span>');
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 200 }, deviceScaleFactor: 1.5 });
  for (const [file, title, { source, text }] of shots()) {
    const body = mask(text).split('\n').map((l) => colour(l)).join('\n');
    await page.setContent(`<style>
      body { margin: 0; background: #0d1117; color: #d6dde6; font: 13.5px/1.5 Menlo, Consolas, monospace; }
      main { padding: 22px 26px; } h1 { font: 700 17px Helvetica, Arial, sans-serif; margin: 0 0 4px; color: #ffffff; }
      p { margin: 0 0 14px; color: #8b97a7; font-size: 12px; } pre { margin: 0; white-space: pre-wrap; word-break: break-word; font: inherit; }
      .ok { color: #4cd07d; } .bad { color: #ff7b72; } .cmd { color: #79b8ff; }
    </style><main><h1>${esc(title)}</h1><p>${esc(source)}</p><pre>${body}</pre></main>`);
    const height = await page.evaluate(() => document.querySelector('main').getBoundingClientRect().height);
    await page.setViewportSize({ width: 1200, height: Math.ceil(height) });
    await page.screenshot({ path: path.join(OUT, `${file}.png`) });
    await page.setViewportSize({ width: 1200, height: 200 });
    console.log(`saved ${file}.png  <- ${source}`);
  }
  await browser.close();
})();
