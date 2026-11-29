"""A pretend AWS CLI for scripts/test/run.sh. It never contacts AWS.

It reads the real templates, so a deployment fails if an imported export does not
exist yet, and a deletion fails while another stack still imports from it.
"""
import json
import os
import re
import sys


STATE = os.environ['FAKE_AWS_STATE']
ROOT = os.environ['FAKE_AWS_ROOT']
args = sys.argv[1:]
with open(os.path.join(STATE, 'calls.log'), 'a') as log:
    log.write(' '.join(args) + '\n')


def opt(name, default=None):
    return args[args.index(name) + 1] if name in args else default


def load_stacks():
    path = os.path.join(STATE, 'stacks.json')
    return json.load(open(path)) if os.path.exists(path) else {}


def save(stacks):
    json.dump(stacks, open(os.path.join(STATE, 'stacks.json'), 'w'), indent=1)


def fail(message, code=255):
    print(message, file=sys.stderr)
    sys.exit(code)


def walk(node):
    yield node
    for child in node.values() if isinstance(node, dict) else node if isinstance(node, list) else []:
        yield from walk(child)


def inspect(short, params):
    """The imports and exports a template really uses with these parameters."""
    # Imported here because it is slow and most calls do not need it.
    from cfnlint.decode import cfn_yaml
    template = cfn_yaml.load(os.path.join(ROOT, 'infra', f'{short}.yaml'))
    services = params.get('DeployServices', 'true') == 'true'
    live = lambda item: services or item.get('Condition') != 'Services'
    parts = [r for r in template['Resources'].values() if live(r)]
    outputs = [o for o in template.get('Outputs', {}).values() if live(o)]
    imports = {n['Fn::ImportValue'] for n in walk(parts + outputs) if isinstance(n, dict) and 'Fn::ImportValue' in n}
    exports = [o['Export']['Name'] for o in outputs if 'Export' in o]
    required = [k for k, v in template.get('Parameters', {}).items() if 'Default' not in v]
    return imports, exports, required


def exports(stacks):
    # Bucket names keep the cafe- prefix that the scripts insist on.
    named = {'cafe-site-bucket': 'cafe-site-fake', 'cafe-code-bucket': 'cafe-code-fake'}
    return {name: named.get(name, f'fake-{name}') for s in stacks.values() for name in s['exports']}


stacks = load_stacks()
service, operation = args[0], args[1]
query = opt('--query', '')

if service == 'sts':
    print('000000000000' if query == 'Account' else 'arn:aws:iam::000000000000:user/test')
elif (service, operation) == ('cloudformation', 'describe-stacks'):
    name = opt('--stack-name')
    if name not in stacks:
        fail(f'An error occurred (ValidationError): Stack with id {name} does not exist')
    if 'StackStatus' in query:
        print(stacks[name]['status'])
    elif 'Tags' in query:
        tag = stacks[name].get('tag', 'cafe')
        print(json.dumps(tag) if opt('--output') == 'json' else tag)
    elif 'DeployServices' in query:
        print(stacks[name]['params'].get('DeployServices', 'true'))
elif (service, operation) == ('cloudformation', 'detect-stack-drift'):
    print(json.dumps({'StackDriftDetectionId': opt('--stack-name')}))
elif (service, operation) == ('cloudformation', 'describe-stack-drift-detection-status'):
    print(json.dumps({'DetectionStatus': os.environ.get('FAKE_DETECTION', 'DETECTION_COMPLETE')}))
elif (service, operation) == ('cloudformation', 'describe-stack-resource-drifts'):
    # As the real service: a schedule outside the default group always looks deleted.
    drifts = []
    if opt('--stack-name') == 'cafe-events':
        drifts.append({'LogicalResourceId': 'DailySummarySchedule', 'PhysicalResourceId': 'cafe-daily-summary',
                       'ResourceType': 'AWS::Scheduler::Schedule', 'StackResourceDriftStatus': 'DELETED'})
    if opt('--stack-name') == os.environ.get('FAKE_DRIFTED_STACK'):
        drifts.append({'LogicalResourceId': 'NotifyQueue', 'PhysicalResourceId': 'q', 'ResourceType': 'AWS::SQS::Queue',
                       'StackResourceDriftStatus': 'MODIFIED', 'PropertyDifferences': [{'PropertyPath': '/VisibilityTimeout'}]})
    print(json.dumps({'StackResourceDrifts': drifts}))
elif (service, operation) == ('cloudformation', 'describe-stack-resource'):
    logical = opt('--logical-resource-id')
    print(json.dumps({'ScheduleGroup': 'cafe-schedules', 'SummaryFunction': 'cafe-summary',
                      'SchedulerRole': 'cafe-scheduler-role'}[logical]))
elif (service, operation) == ('scheduler', 'get-schedule'):
    case = os.environ.get('FAKE_SCHEDULE', 'good')
    if opt('--group-name') != 'cafe-schedules' or case == 'missing':
        fail('An error occurred (ResourceNotFoundException) when calling the GetSchedule operation')
    live = {'ScheduleExpression': 'cron(0 20 * * ? *)', 'ScheduleExpressionTimezone': 'Asia/Thimphu',
            'State': 'ENABLED', 'FlexibleTimeWindow': {'Mode': 'OFF'},
            'Target': {'Arn': 'arn:aws:lambda:us-east-1:x:function:cafe-summary', 'Input': '{}',
                       'RoleArn': 'arn:aws:iam::x:role/cafe-scheduler-role',
                       'RetryPolicy': {'MaximumRetryAttempts': 2}}}
    if case == 'disabled':
        live['State'] = 'DISABLED'
    if case == 'wrong-zone':
        live['ScheduleExpressionTimezone'] = 'UTC'
    if case == 'wrong-target':
        live['Target']['Arn'] = 'arn:aws:lambda:us-east-1:x:function:other'
    print(json.dumps(live))
elif (service, operation) == ('cloudformation', 'list-exports'):
    wanted = re.search(r"Name=='([^']+)'", query).group(1)
    value = exports(stacks).get(wanted)
    if opt('--output') == 'json':
        print(json.dumps(value))
    else:
        # As the real CLI does with more than one page: one result per page.
        print(f'{value or "None"}\nNone')
elif (service, operation) == ('cloudformation', 'package'):
    open(opt('--output-template-file'), 'w').write('packaged')
elif (service, operation) == ('cloudformation', 'deploy'):
    name = opt('--stack-name')
    short = name[len('cafe-'):]
    assert 'Project=cafe' in args, 'stack is not tagged'
    params = dict(stacks.get(name, {}).get('params', {}))
    if '--parameter-overrides' in args:
        for item in args[args.index('--parameter-overrides') + 1:]:
            if item.startswith('--'):
                break
            key, value = item.split('=', 1)
            params[key] = value
    imports, exported, required = inspect(short, params)
    missing = sorted(imports - set(exports(stacks)))
    if missing:
        fail(f'No export named {missing[0]} found')
    unset = [k for k in required if k not in params]
    if unset:
        fail(f'Parameters: {unset} must have values')
    if name == os.environ.get('FAKE_AWS_FAIL_STACK'):
        fail('Failed to create/update the stack')
    stacks[name] = {'status': 'CREATE_COMPLETE', 'params': params, 'exports': exported, 'imports': sorted(imports)}
    save(stacks)
elif (service, operation) == ('cloudformation', 'delete-stack'):
    name = opt('--stack-name')
    mine = set(stacks[name]['exports'])
    users = [n for n, s in stacks.items() if n != name and mine & set(s['imports'])]
    if users:
        fail(f'Export of {name} is in use by {users}')
    flag = os.path.join(STATE, 'failed-once-' + name)
    always = name == os.environ.get('FAKE_AWS_DELETE_ALWAYS_FAILS')
    if always or (name == os.environ.get('FAKE_AWS_DELETE_FAILS_ONCE') and not os.path.exists(flag)):
        open(flag, 'w')
    else:
        del stacks[name]
        save(stacks)
elif (service, operation) == ('cloudformation', 'wait'):
    if args[2] == 'stack-delete-complete' and opt('--stack-name') in stacks:
        fail('Waiter StackDeleteComplete failed')
elif (service, operation) == ('cloudformation', 'describe-stack-resources'):
    name = opt('--stack-name')
    if 'CloudTrail::Trail' in query:
        print('cafe-trail' if name == 'cafe-monitoring' else '')
    elif 'S3::Bucket' in query:
        print({'cafe-monitoring': 'cafe-trail-logs-x', 'cafe-data': 'cafe-code-x', 'cafe-edge': 'cafe-site-x\tcafe-menu-images-x', 'cafe-pipeline': 'cafe-artifacts-x'}.get(name, ''))
    elif name == 'cafe-compute':
        print('cafe-menu-service\tcafe-order-service')
elif (service, operation) == ('ecr', 'describe-images'):
    sys.exit(0 if os.path.exists(os.path.join(STATE, 'pushed-' + opt('--repository-name'))) else 254)
elif (service, operation) == ('ecr', 'list-images'):
    flag = os.path.join(STATE, 'emptied-' + opt('--repository-name'))
    print('[]' if os.path.exists(flag) else '[{"imageDigest":"sha256:1"}]')
elif (service, operation) == ('ecr', 'batch-delete-image'):
    open(os.path.join(STATE, 'emptied-' + opt('--repository-name')), 'w')
    print(0)
elif (service, operation) == ('ecr', 'get-login-password'):
    print('token')
elif (service, operation) == ('lambda', 'invoke'):
    date = json.loads(opt('--payload')).get('date', '2026-01-01')
    open(args[-1], 'w').write(json.dumps({'date': date, 'totalOrders': 0}))
    print('None')
elif (service, operation) == ('dynamodb', 'get-item'):
    print(json.dumps({'Item': json.loads(opt('--key'))}))
elif (service, operation) == ('codeconnections', 'get-connection'):
    print('PENDING')
elif (service, operation) == ('s3', 'sync'):
    source = args[2]
    listing = sorted(os.path.relpath(os.path.join(d, f), source) for d, _, files in os.walk(source) for f in files)
    json.dump({'files': listing, 'config': json.load(open(os.path.join(source, 'config.json'))),
               'photos': json.load(open(os.path.join(source, 'images/index.json')))['photos']},
              open(os.path.join(STATE, 'site.json'), 'w'))
elif (service, operation) == ('cloudfront', 'create-invalidation'):
    print('INV1\tInProgress')
elif (service, operation) == ('ecs', 'list-task-definitions'):
    print('arn:aws:ecs:us-east-1:000000000000:task-definition/' + opt('--family-prefix') + ':3')
elif (service, operation) == ('cognito-idp', 'admin-get-user'):
    if os.path.exists(os.path.join(STATE, 'user-' + opt('--username'))):
        print('{}')
    else:
        fail('An error occurred (UserNotFoundException)')
elif (service, operation) == ('cognito-idp', 'admin-create-user'):
    open(os.path.join(STATE, 'user-' + opt('--username')), 'w')
elif (service, operation) == ('cognito-idp', 'admin-set-user-password'):
    with open(os.path.join(STATE, 'passwords.jsonl'), 'a') as out:
        password = open(opt('--password')[len('file://'):]).read()
        out.write(json.dumps({'Username': opt('--username'), 'Password': password, 'Permanent': '--permanent' in args}) + '\n')
