"""CloudFormation drift detection for the cafe stacks. Run through check-drift.sh.

CloudFormation identifies an EventBridge Scheduler schedule by its name only, so
it looks in the default group and reports a schedule in any other group as
DELETED. Such a result is checked again here: the schedule is read from the
stack's own group and compared with the template. It only counts as drift when it
is missing there or differs.
"""
import json
import subprocess
import sys
import time

from cfnlint.decode import cfn_yaml

STACKS = ['network', 'data', 'auth', 'alb', 'compute', 'edge', 'events', 'pipeline', 'monitoring']


class AwsError(Exception):
    pass


def aws(*args):
    # JSON output: with text output, queries run once per page of results.
    result = subprocess.run(['aws', *args, '--output', 'json'], capture_output=True, text=True)
    if result.returncode != 0:
        raise AwsError(result.stderr.strip())
    return json.loads(result.stdout) if result.stdout.strip() else None


def project_tag(stack):
    """The stack's Project tag, or False when the stack does not exist."""
    try:
        return aws('cloudformation', 'describe-stacks', '--stack-name', stack,
                   '--query', "Stacks[0].Tags[?Key=='Project'].Value | [0]")
    except AwsError as err:
        if 'does not exist' in str(err):
            return False
        raise


def physical_id(stack, logical_id):
    return aws('cloudformation', 'describe-stack-resource', '--stack-name', stack,
               '--logical-resource-id', logical_id, '--query', 'StackResourceDetail.PhysicalResourceId')


def check_schedule(stack, short, logical_id, name):
    """Compare the live schedule with the template. Returns (group, differences)."""
    properties = cfn_yaml.load(f'infra/{short}.yaml')['Resources'][logical_id]['Properties']
    group = physical_id(stack, properties['GroupName']['Ref'])
    try:
        live = aws('scheduler', 'get-schedule', '--group-name', group, '--name', name)
    except AwsError as err:
        if 'ResourceNotFoundException' in str(err):
            return group, ['it does not exist']
        raise

    target = properties['Target']
    function = physical_id(stack, target['Arn']['Fn::GetAtt'][0])
    role = physical_id(stack, target['RoleArn']['Fn::GetAtt'][0])
    compared = {
        'ScheduleExpression': (properties['ScheduleExpression'], live.get('ScheduleExpression')),
        'ScheduleExpressionTimezone': (properties['ScheduleExpressionTimezone'], live.get('ScheduleExpressionTimezone')),
        'State': (properties['State'], live.get('State')),
        'FlexibleTimeWindow.Mode': (properties['FlexibleTimeWindow']['Mode'], live['FlexibleTimeWindow']['Mode']),
        'Target.Input': (target['Input'], live['Target'].get('Input')),
        'Target.RetryPolicy.MaximumRetryAttempts': (
            target['RetryPolicy']['MaximumRetryAttempts'],
            live['Target'].get('RetryPolicy', {}).get('MaximumRetryAttempts')),
        'Target.Arn': (f':function:{function}', live['Target']['Arn']),
        'Target.RoleArn': (f':role/{role}', live['Target']['RoleArn']),
    }
    differences = []
    for key, (expected, actual) in compared.items():
        arn = key.endswith('Arn')
        if not (str(actual).endswith(expected) if arn else actual == expected):
            differences.append(f'{key}: expected {expected}, found {actual}')
    return group, differences


def detect(stack):
    detection = aws('cloudformation', 'detect-stack-drift', '--stack-name', stack)['StackDriftDetectionId']
    for _ in range(60):
        status = aws('cloudformation', 'describe-stack-drift-detection-status',
                     '--stack-drift-detection-id', detection)
        if status['DetectionStatus'] != 'DETECTION_IN_PROGRESS':
            break
        time.sleep(5)
    if status['DetectionStatus'] != 'DETECTION_COMPLETE':
        raise AwsError(f"drift detection ended as {status['DetectionStatus']}: "
                       f"{status.get('DetectionStatusReason', '')}")
    return aws('cloudformation', 'describe-stack-resource-drifts', '--stack-name', stack,
               '--stack-resource-drift-status-filters', 'MODIFIED', 'DELETED')['StackResourceDrifts']


def main(names):
    drifted = checked = 0
    for short in names or STACKS:
        stack = f'cafe-{short}'
        tag = project_tag(stack)
        if tag is False:
            continue
        if tag != 'cafe':
            print(f'{stack}: not tagged Project=cafe, left alone')
            continue
        checked += 1
        real, explained = [], []
        try:
            for drift in detect(stack):
                logical, status = drift['LogicalResourceId'], drift['StackResourceDriftStatus']
                if drift['ResourceType'] == 'AWS::Scheduler::Schedule' and status == 'DELETED':
                    group, differences = check_schedule(stack, short, logical, drift['PhysicalResourceId'])
                    if differences:
                        real.append(f'{logical} (group {group}): ' + '; '.join(differences))
                    else:
                        explained.append(f'{logical}: reported DELETED, but it exists in group {group} '
                                         'and matches the template')
                else:
                    paths = ', '.join(d['PropertyPath'] for d in drift.get('PropertyDifferences', []))
                    real.append(f'{logical} {status} {paths}'.rstrip())
        except AwsError as err:
            real.append(f'could not check: {err}')
        drifted += bool(real)
        print(f"{stack}: {'DRIFTED' if real else 'IN SYNC'}")
        for line in explained:
            print(f'    ok     {line}')
        for line in real:
            print(f'    DRIFT  {line}')
    print(f'\n{checked} stack(s) checked, {drifted} drifted')
    return 1 if drifted or not checked else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
