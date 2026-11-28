"""Project rules that cfn-lint does not check. Run through scripts/validate.sh.

Needs the Python that ships with cfn-lint, and network access to the public AWS
service reference (https://servicereference.us-east-1.amazonaws.com).
"""
import glob
import json
import re
import sys
import urllib.request

from cfnlint.decode import cfn_yaml
from cfnlint.schema import PROVIDER_SCHEMA_MANAGER

# Deployment order. An import may only come from an earlier stack.
ORDER = ['network', 'data', 'auth', 'alb', 'compute', 'edge', 'events', 'pipeline', 'monitoring']
# Actions that list a resource type but still need "*" in this project.
WILDCARD_EXCEPTIONS = {'ecs:ListTasks': 'only takes a container instance, which Fargate lacks'}
NAME_KEYS = re.compile(r'^(Name|\w*(Name|Family))$')
TAG_PROPERTIES = ('Tags', 'UserPoolTags', 'ResourceTags')
NOT_RESOURCE_NAMES = {'DisplayName', 'GroupName', 'StageName', 'BranchName', 'ClusterName', 'ServiceName', 'FileName',
                      'MetricName', 'AttributeName', 'IndexName', 'FunctionName', 'PolicyName'}

problems = []
counts = {'resources': 0, 'tagged': 0, 'untaggable': 0, 'statements': 0, 'actions': 0, 'imports': 0}
reference = {}


def fail(stack, message):
    problems.append(f'{stack}: {message}')


def service_actions(service):
    if service not in reference:
        url = f'https://servicereference.us-east-1.amazonaws.com/v1/{service}/{service}.json'
        with urllib.request.urlopen(url, timeout=20) as response:
            data = json.load(response)
        reference[service] = {a['Name']: [r['Name'] for r in a.get('Resources', [])] for a in data['Actions']}
    return reference[service]


def walk(node):
    yield node
    if isinstance(node, dict):
        for value in node.values():
            yield from walk(value)
    elif isinstance(node, list):
        for value in node:
            yield from walk(value)


def taggable(kind):
    if kind == 'AWS::Serverless::Function':
        return True
    schema = PROVIDER_SCHEMA_MANAGER.get_resource_schema('us-east-1', kind).schema
    return bool(schema.get('tagging', {}).get('taggable', False)
                or any(k in schema.get('properties', {}) for k in TAG_PROPERTIES))


def has_project_tag(properties):
    tags = next((properties[k] for k in TAG_PROPERTIES if k in properties), None)
    if isinstance(tags, dict):
        return tags.get('Project') == 'cafe'
    return any(t.get('Key') == 'Project' and t.get('Value') == 'cafe' for t in tags or [])


def check_statement(stack, statement, text):
    counts['statements'] += 1
    actions = statement.get('Action', [])
    actions = actions if isinstance(actions, list) else [actions]
    resources = statement.get('Resource', [])
    resources = resources if isinstance(resources, list) else [resources]
    if 'NotAction' in statement or 'NotResource' in statement:
        fail(stack, 'NotAction and NotResource are not allowed')
    for action in actions:
        counts['actions'] += 1
        action = str(action)
        if '*' in action:
            fail(stack, f'wildcard action {action}')
            continue
        service, name = action.split(':', 1)
        known = service_actions(service)
        if name not in known:
            fail(stack, f'unknown IAM action {action}')
            continue
        if '*' in [str(r) for r in resources]:
            if known[name] and action not in WILDCARD_EXCEPTIONS:
                fail(stack, f'{action} uses Resource "*" but supports {known[name]}')
            if 'Wildcard resource required' not in text:
                fail(stack, f'Resource "*" for {action} has no explaining comment')
        elif not known[name]:
            fail(stack, f'{action} has no resource types, so a specific Resource would never match')


def main():
    exports, imports = {}, []
    paths = sorted(glob.glob('infra/*.yaml'))
    paths = [p for p in paths if 'buildspec' not in p]
    architecture = open('docs/ARCHITECTURE.md').read()
    for path in paths:
        stack = path[len('infra/'):-len('.yaml')]
        text = open(path).read()
        template = cfn_yaml.load(path)
        for logical, resource in template['Resources'].items():
            counts['resources'] += 1
            kind, props = resource['Type'], resource.get('Properties', {})
            if resource.get('DeletionPolicy') != 'Delete':
                fail(stack, f'{logical} lacks DeletionPolicy: Delete')
            if resource.get('UpdateReplacePolicy', 'Delete') != 'Delete':
                fail(stack, f'{logical} keeps resources on replacement')
            if taggable(kind):
                counts['tagged'] += 1
                if not has_project_tag(props):
                    fail(stack, f'{logical} ({kind}) lacks the tag Project=cafe')
            else:
                counts['untaggable'] += 1
            for key, value in props.items():
                if NAME_KEYS.match(key) and key not in NOT_RESOURCE_NAMES and isinstance(value, str):
                    if not re.match(r'^(/cafe/|(/(aws/(lambda|codebuild)|ecs)/)?cafe-)', value):
                        fail(stack, f'{logical}.{key} "{value}" does not start with cafe-')
            for key in ('FunctionName', 'GroupName', 'PolicyName'):
                value = props.get(key)
                if isinstance(value, str) and not value.startswith(('cafe-', 'student', 'staff')):
                    fail(stack, f'{logical}.{key} "{value}" does not start with cafe-')
        for node in walk(template['Resources']):
            if not isinstance(node, dict):
                continue
            if 'PolicyDocument' in node and 'PolicyName' in node:
                for statement in node['PolicyDocument']['Statement']:
                    check_statement(stack, statement, text)
            if 'Fn::ImportValue' in node:
                imports.append((stack, node['Fn::ImportValue']))
        for node in walk(template.get('Outputs', {})):
            if isinstance(node, dict) and 'Fn::ImportValue' in node:
                imports.append((stack, node['Fn::ImportValue']))
        for output in template.get('Outputs', {}).values():
            if 'Export' in output:
                name = output['Export']['Name']
                if not str(name).startswith('cafe-'):
                    fail(stack, f'export {name} does not start with cafe-')
                if name in exports:
                    fail(stack, f'export {name} is defined twice')
                exports[name] = stack
                if f'`{name}`' not in architecture:
                    fail(stack, f'export {name} is missing from docs/ARCHITECTURE.md')

    for stack, name in imports:
        counts['imports'] += 1
        if name not in exports:
            fail(stack, f'imports {name}, which no stack exports')
        elif ORDER.index(exports[name]) >= ORDER.index(stack):
            fail(stack, f'imports {name} from {exports[name]}, which deploys later')

    for path in glob.glob('infra/*') + glob.glob('scripts/**/*', recursive=True):
        try:
            content = open(path).read()
        except (IsADirectoryError, UnicodeDecodeError):
            continue
        for found in re.findall(r'(?<![\w.-])\d{12}(?![\w.-])', content):
            # The script tests use obviously fake ids.
            fake = found in ('0' * 12, '1' * 12)
            if not (fake and path.startswith('scripts/test/')):
                fail(path, f'looks like a hard coded account id: {found}')

    missing = set(ORDER) - {p[len('infra/'):-len('.yaml')] for p in paths}
    if missing:
        fail('infra', f'missing templates: {sorted(missing)}')

    print(f"templates: {len(paths)}  resources: {counts['resources']} "
          f"({counts['tagged']} tagged Project=cafe, {counts['untaggable']} types without tags)")
    print(f"IAM statements: {counts['statements']}  actions checked: {counts['actions']}")
    print(f"exports: {len(exports)}  imports: {counts['imports']}")
    for name, reason in WILDCARD_EXCEPTIONS.items():
        print(f'wildcard exception: {name} {reason}')
    for problem in problems:
        print(f'PROBLEM  {problem}')
    print(f'{len(problems)} problem(s)')
    return 1 if problems else 0


if __name__ == '__main__':
    sys.exit(main())
