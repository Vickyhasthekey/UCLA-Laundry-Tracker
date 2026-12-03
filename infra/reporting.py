"""Prepare or deploy Grace's pinned backend without merging teammates' folders.

uv run --with boto3 --with 'botocore[crt]' --with pyyaml infra/reporting.py --prepare-only
Add --deploy to deploy the isolated development stack (billable resources).
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import uuid

import boto3
import yaml

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / 'infra/.artifacts'
LOCK = ROOT / 'infra/backend-source.json'
STACK = 'laundry-reporting-dev'
REGION = 'us-east-2'


class TemplateLoader(yaml.SafeLoader):
    pass


def intrinsic(loader, tag, node):
    value = (loader.construct_scalar(node) if isinstance(node, yaml.ScalarNode)
             else loader.construct_sequence(node) if isinstance(node, yaml.SequenceNode)
             else loader.construct_mapping(node))
    key = tag if tag == 'Ref' else 'Fn::' + tag
    if tag == 'GetAtt' and isinstance(value, str):
        value = value.split('.', 1)
    return {key: value}


TemplateLoader.add_multi_constructor('!', intrinsic)


def template_for(artifact):
    """Overlay only compute, routes and documented IAM additions; retain all data keys."""
    template = yaml.load((ROOT / 'infra/template.yaml').read_text(), Loader=TemplateLoader)
    template['Description'] = 'Isolated reporting integration environment using the pinned Member B backend'
    template['Metadata']['com.aws.cloudformation.Context']['ref'] = 'docs/backend-integration.md'
    backend = template['Resources']['Backend']['Properties']
    backend.update(Runtime='nodejs22.x', CodeUri=str(artifact), Handler='index.handler', Timeout=20, MemorySize=256)
    statements = backend['Policies'][0]['Statement']
    # These additional operations are explicitly required in B's docs/api.md.
    statements[0]['Action'] = ['dynamodb:Scan', 'dynamodb:GetItem']
    statements[1]['Action'] = ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem']
    statements[2]['Action'] = ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:PutItem', 'dynamodb:UpdateItem']
    routes = [('Health', 'GET', '/health'), ('Rooms', 'GET', '/rooms'),
              ('Machines', 'GET', '/rooms/{roomId}/machines'),
              ('MachineDetail', 'GET', '/machines/{code}'),
              ('CreateReport', 'POST', '/machines/{code}/reports'),
              ('UndoReport', 'DELETE', '/reports/{id}')]
    backend['Events'] = {name: {'Type': 'HttpApi', 'Properties': {'ApiId': {'Ref': 'Api'}, 'Path': path, 'Method': method}}
                         for name, method, path in routes}
    # Optional features are isolated from the pinned reporting backend.
    template['Resources']['Features'] = {
        'Type': 'AWS::Serverless::Function',
        'Properties': {
            'Runtime': 'nodejs22.x', 'Handler': 'index.handler',
            'CodeUri': str(ROOT / 'infra/features/build'), 'Timeout': 25, 'MemorySize': 256,
            'Environment': {'Variables': {
                'MACHINES_TABLE': {'Ref': 'Machines'}, 'RATE_LIMIT_TABLE': {'Ref': 'RateLimits'},
                'REPORTS_TABLE': {'Ref': 'Reports'},
                'DEVICE_HASH_SECRET_ARN': {'Ref': 'DeviceHashSecret'}}},
            'Policies': [{'Statement': [
                {'Effect': 'Allow', 'Action': ['dynamodb:Query'], 'Resource':
                 {'Fn::Sub': '${Machines.Arn}/index/ByCode'}},
                # Read-only: one machine's recent reports, for the counts in clothes tips.
                {'Effect': 'Allow', 'Action': ['dynamodb:Query'], 'Resource': {'Fn::GetAtt': ['Reports', 'Arn']}},
                {'Effect': 'Allow', 'Action': ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem'],
                 'Resource': {'Fn::GetAtt': ['RateLimits', 'Arn']}},
                {'Effect': 'Allow', 'Action': ['secretsmanager:GetSecretValue'], 'Resource': {'Ref': 'DeviceHashSecret'}},
                {'Effect': 'Allow', 'Action': ['bedrock:InvokeModel'], 'Resource':
                 {'Fn::Sub': 'arn:${AWS::Partition}:bedrock:${AWS::Region}::foundation-model/amazon.nova-lite-v1:0'}}]}],
            'Events': {
                'ClothesTips': {'Type': 'HttpApi', 'Properties': {'ApiId': {'Ref': 'Api'}, 'Path': '/clothes-tips', 'Method': 'POST'}},
                'Availability': {'Type': 'HttpApi', 'Properties': {'ApiId': {'Ref': 'Api'}, 'Path': '/rooms/{roomId}/availability', 'Method': 'GET'}}}}}
    template['Resources']['FeaturesLogs'] = {'Type': 'AWS::Logs::LogGroup', 'Properties': {
        'LogGroupName': {'Fn::Sub': '/aws/lambda/${Features}'}, 'RetentionInDays': 7}}
    template['Outputs']['FeaturesFunction'] = {'Value': {'Ref': 'Features'}}
    add_staff(template)
    add_push(template)
    return template


STAFF_ROUTES = [('StaffConfig', 'GET', '/staff-config', False), ('RoomLayout', 'GET', '/rooms/{roomId}/layout', False),
                ('AdminMe', 'GET', '/admin/me', True), ('AdminReports', 'GET', '/admin/reports', True),
                ('AdminReport', 'PATCH', '/admin/reports/{id}', True),
                ('AdminMachine', 'PATCH', '/admin/machines/{code}', True),
                ('AdminMachineFixed', 'POST', '/admin/machines/{code}/fixed', True),
                ('AdminCreateMachine', 'POST', '/admin/machines', True),
                ('AdminBulkMachines', 'POST', '/admin/machines/bulk', True),
                ('AdminBulkReports', 'POST', '/admin/reports/bulk', True),
                ('AdminRemoveReport', 'POST', '/admin/reports/{id}/remove', True),
                ('Settings', 'GET', '/settings', False), ('AdminSettings', 'PUT', '/admin/settings', True),
                ('AdminRestoreReport', 'POST', '/admin/reports/{id}/restore', True),
                ('AdminCreateRoom', 'POST', '/admin/rooms', True)]
STAFF_LOCAL_URLS = ['http://localhost:5175/admin', 'http://localhost:5177/admin']


def add_staff(template):
    """Staff sign-in (Cognito hosted UI) and the staff/inventory Lambda from docs/staff-api.md."""
    resources = template['Resources']
    auth_domain = {'Fn::Sub': 'https://${StaffUserPoolDomain}.auth.${AWS::Region}.amazoncognito.com'}
    resources['StaffUserPool'] = {'Type': 'AWS::Cognito::UserPool', 'Properties': {
        'UserPoolName': {'Fn::Sub': '${AWS::StackName}-staff'},
        'AdminCreateUserConfig': {'AllowAdminCreateUserOnly': True},
        'UsernameAttributes': ['email'], 'AutoVerifiedAttributes': ['email'],
        'UsernameConfiguration': {'CaseSensitive': False},
        'AccountRecoverySetting': {'RecoveryMechanisms': [{'Name': 'verified_email', 'Priority': 1}]},
        'Policies': {'PasswordPolicy': {'MinimumLength': 12, 'TemporaryPasswordValidityDays': 7}}}}
    urls = [{'Fn::Sub': 'https://${Distribution.DomainName}/admin'}, *STAFF_LOCAL_URLS]
    resources['StaffUserPoolClient'] = {'Type': 'AWS::Cognito::UserPoolClient', 'Properties': {
        'UserPoolId': {'Ref': 'StaffUserPool'}, 'ClientName': 'staff-web', 'GenerateSecret': False,
        'AllowedOAuthFlowsUserPoolClient': True, 'AllowedOAuthFlows': ['code'],
        'AllowedOAuthScopes': ['openid', 'email'], 'SupportedIdentityProviders': ['COGNITO'],
        'ExplicitAuthFlows': ['ALLOW_REFRESH_TOKEN_AUTH'], 'PreventUserExistenceErrors': 'ENABLED',
        'EnableTokenRevocation': True, 'CallbackURLs': urls, 'LogoutURLs': list(urls)}}
    resources['StaffUserPoolDomain'] = {'Type': 'AWS::Cognito::UserPoolDomain', 'Properties': {
        'UserPoolId': {'Ref': 'StaffUserPool'}, 'Domain': {'Fn::Sub': 'laundry-staff-${AWS::AccountId}'}}}

    api = resources['Api']['Properties']
    # No default authorizer: only routes that name StaffJwt require a token.
    api['Auth'] = {'Authorizers': {'StaffJwt': {
        'IdentitySource': '$request.header.Authorization',
        'JwtConfiguration': {'issuer': {'Fn::Sub': 'https://cognito-idp.${AWS::Region}.amazonaws.com/${StaffUserPool}'},
                             'audience': [{'Ref': 'StaffUserPoolClient'}]}}}}
    cors = api['CorsConfiguration']
    if 'PATCH' not in cors['AllowMethods']:
        cors['AllowMethods'].insert(cors['AllowMethods'].index('OPTIONS'), 'PATCH')
    if 'Authorization' not in cors['AllowHeaders']:
        cors['AllowHeaders'].append('Authorization')

    def event(method, path, staff_only):
        properties = {'ApiId': {'Ref': 'Api'}, 'Path': path, 'Method': method}
        if staff_only:
            properties['Auth'] = {'Authorizer': 'StaffJwt'}
        return {'Type': 'HttpApi', 'Properties': properties}

    resources['Staff'] = {
        'Type': 'AWS::Serverless::Function',
        'Properties': {
            'Runtime': 'nodejs22.x', 'Handler': 'index.handler',
            'CodeUri': str(ROOT / 'infra/staff/build'), 'Timeout': 15, 'MemorySize': 256,
            'Environment': {'Variables': {
                'ROOMS_TABLE': {'Ref': 'Rooms'}, 'MACHINES_TABLE': {'Ref': 'Machines'}, 'REPORTS_TABLE': {'Ref': 'Reports'},
                'SETTINGS_TABLE': {'Ref': 'RateLimits'},
                'STAFF_AUTH_DOMAIN': auth_domain, 'STAFF_CLIENT_ID': {'Ref': 'StaffUserPoolClient'}}},
            'Policies': [{'Statement': [
                {'Effect': 'Allow', 'Action': ['dynamodb:GetItem', 'dynamodb:UpdateItem', 'dynamodb:PutItem'],
                 'Resource': {'Fn::GetAtt': ['Rooms', 'Arn']}},
                {'Effect': 'Allow', 'Action': ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:PutItem'],
                 'Resource': {'Fn::GetAtt': ['Machines', 'Arn']}},
                {'Effect': 'Allow', 'Action': ['dynamodb:Query'], 'Resource': {'Fn::Sub': '${Machines.Arn}/index/ByCode'}},
                {'Effect': 'Allow', 'Action': ['dynamodb:Scan', 'dynamodb:Query', 'dynamodb:UpdateItem'],
                 'Resource': {'Fn::GetAtt': ['Reports', 'Arn']}},
                {'Effect': 'Allow', 'Action': ['dynamodb:Query'], 'Resource': {'Fn::Sub': '${Reports.Arn}/index/ByReportId'}},
                # One settings item (archive days) in the rate-limit table.
                {'Effect': 'Allow', 'Action': ['dynamodb:GetItem', 'dynamodb:PutItem'], 'Resource': {'Fn::GetAtt': ['RateLimits', 'Arn']},
                 'Condition': {'ForAllValues:StringEquals': {'dynamodb:LeadingKeys': ['settings:staff']}}}]}],
            'Events': {name: event(method, path, staff_only) for name, method, path, staff_only in STAFF_ROUTES}}}
    resources['StaffLogs'] = {'Type': 'AWS::Logs::LogGroup', 'Properties': {
        'LogGroupName': {'Fn::Sub': '/aws/lambda/${Staff}'}, 'RetentionInDays': 7}}
    template['Outputs'].update({
        'StaffFunction': {'Value': {'Ref': 'Staff'}},
        'StaffUserPoolId': {'Value': {'Ref': 'StaffUserPool'}},
        'StaffClientId': {'Value': {'Ref': 'StaffUserPoolClient'}},
        'StaffAuthDomain': {'Value': auth_domain}})


PUSH_ROUTES = [('PushConfig', 'GET', '/push-config'), ('PutTimer', 'PUT', '/timers/{id}'), ('DeleteTimer', 'DELETE', '/timers/{id}')]
VAPID_PENDING = '{"pending":true}'


def add_push(template):
    """Timer alerts when the page is closed: Web Push sent by EventBridge Scheduler (docs/push.md)."""
    resources = template['Resources']
    cors = resources['Api']['Properties']['CorsConfiguration']
    if 'PUT' not in cors['AllowMethods']:
        cors['AllowMethods'].insert(cors['AllowMethods'].index('OPTIONS'), 'PUT')
    function_name = {'Fn::Sub': '${AWS::StackName}-push'}
    # Filled with a generated key pair by ensure_vapid() after the first deploy; CloudFormation
    # never overwrites it because this placeholder doesn't change.
    resources['PushVapidSecret'] = {'Type': 'AWS::SecretsManager::Secret', 'DeletionPolicy': 'Retain', 'UpdateReplacePolicy': 'Retain',
        'Properties': {'Description': 'VAPID key pair for timer push alerts; server-only', 'SecretString': VAPID_PENDING}}
    resources['PushScheduleGroup'] = {'Type': 'AWS::Scheduler::ScheduleGroup', 'Properties': {'Name': {'Fn::Sub': '${AWS::StackName}-timers'}}}
    resources['PushSchedulerRole'] = {'Type': 'AWS::IAM::Role', 'Properties': {
        'AssumeRolePolicyDocument': {'Version': '2012-10-17', 'Statement': [{'Effect': 'Allow',
            'Principal': {'Service': 'scheduler.amazonaws.com'}, 'Action': 'sts:AssumeRole',
            'Condition': {'StringEquals': {'aws:SourceAccount': {'Ref': 'AWS::AccountId'}}}}]},
        'Policies': [{'PolicyName': 'invoke-push', 'PolicyDocument': {'Version': '2012-10-17', 'Statement': [{'Effect': 'Allow',
            'Action': 'lambda:InvokeFunction',
            'Resource': {'Fn::Sub': 'arn:${AWS::Partition}:lambda:${AWS::Region}:${AWS::AccountId}:function:${AWS::StackName}-push'}}]}}]}}
    resources['Push'] = {
        'Type': 'AWS::Serverless::Function',
        'Properties': {
            'FunctionName': function_name, 'Runtime': 'nodejs22.x', 'Handler': 'index.handler',
            'CodeUri': str(ROOT / 'infra/push/build'), 'Timeout': 15, 'MemorySize': 256,
            'Environment': {'Variables': {
                'RATE_LIMIT_TABLE': {'Ref': 'RateLimits'}, 'DEVICE_HASH_SECRET_ARN': {'Ref': 'DeviceHashSecret'},
                'VAPID_SECRET_ARN': {'Ref': 'PushVapidSecret'}, 'SCHEDULE_GROUP': {'Ref': 'PushScheduleGroup'},
                'SCHEDULER_ROLE_ARN': {'Fn::GetAtt': ['PushSchedulerRole', 'Arn']},
                'SITE_URL': {'Fn::Sub': 'https://${Distribution.DomainName}'}}},
            'Policies': [{'Statement': [
                {'Effect': 'Allow', 'Action': ['scheduler:CreateSchedule', 'scheduler:UpdateSchedule', 'scheduler:DeleteSchedule'],
                 'Resource': {'Fn::Sub': 'arn:${AWS::Partition}:scheduler:${AWS::Region}:${AWS::AccountId}:schedule/${PushScheduleGroup}/*'}},
                {'Effect': 'Allow', 'Action': 'iam:PassRole', 'Resource': {'Fn::GetAtt': ['PushSchedulerRole', 'Arn']},
                 'Condition': {'StringEquals': {'iam:PassedToService': 'scheduler.amazonaws.com'}}},
                {'Effect': 'Allow', 'Action': ['dynamodb:UpdateItem'], 'Resource': {'Fn::GetAtt': ['RateLimits', 'Arn']}},
                {'Effect': 'Allow', 'Action': ['secretsmanager:GetSecretValue'],
                 'Resource': [{'Ref': 'DeviceHashSecret'}, {'Ref': 'PushVapidSecret'}]}]}],
            'Events': {name: {'Type': 'HttpApi', 'Properties': {'ApiId': {'Ref': 'Api'}, 'Path': path, 'Method': method}}
                       for name, method, path in PUSH_ROUTES}}}
    resources['PushLogs'] = {'Type': 'AWS::Logs::LogGroup', 'Properties': {
        'LogGroupName': {'Fn::Sub': '/aws/lambda/${Push}'}, 'RetentionInDays': 7}}
    template['Outputs'].update({'PushFunction': {'Value': {'Ref': 'Push'}}, 'PushVapidSecretArn': {'Value': {'Ref': 'PushVapidSecret'}}})


def ensure_vapid(session, outputs):
    """Generates the VAPID key pair once. The keys go straight into Secrets Manager, never to the terminal."""
    sm = session.client('secretsmanager')
    arn = outputs['PushVapidSecretArn']
    if sm.get_secret_value(SecretId=arn)['SecretString'] != VAPID_PENDING:
        return
    keys = subprocess.check_output(['node', 'scripts/vapid.mjs'], cwd=ROOT / 'infra/push', text=True)
    if set(json.loads(keys)) != {'publicKey', 'privateKey'}:
        raise ValueError('Unexpected VAPID key output')
    sm.put_secret_value(SecretId=arn, SecretString=keys)
    print('Timer alerts: VAPID keys created.')


def run(command, cwd=ROOT, env=None):
    subprocess.run(command, cwd=cwd, env=env, check=True)


def prepare():
    lock = json.loads(LOCK.read_text())
    commit = subprocess.check_output(['git', 'rev-parse', lock['commit'] + '^{commit}'], cwd=ROOT, text=True).strip()
    if commit != lock['commit']:
        raise ValueError('Backend source must be pinned to a full commit hash')
    patch_path = (ROOT / lock['patch']).resolve() if lock.get('patch') else None
    if patch_path and not patch_path.is_relative_to(ROOT / 'infra/backend-patches'):
        raise ValueError('Backend patches must stay in infra/backend-patches')
    patch_digest = hashlib.sha256(patch_path.read_bytes()).hexdigest() if patch_path else ''
    source = ARTIFACTS / (commit + ('-' + patch_digest[:12] if patch_digest else ''))
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    if not source.exists():
        with tempfile.TemporaryDirectory(prefix='laundry-backend-') as temporary:
            archive = Path(temporary) / 'source.tar'
            run(['git', 'archive', '--format=tar', '--output', str(archive), commit, 'backend', 'data', 'docs/api.md'])
            destination = Path(temporary) / 'source'
            destination.mkdir()
            with tarfile.open(archive) as package:
                package.extractall(destination, filter='data')
            if patch_path:
                run(['patch', '-p1', '--batch', '--forward', '--input', str(patch_path)], cwd=destination)
            shutil.copytree(destination, source)
    backend = source / 'backend'
    run(['npm', 'ci', '--no-audit', '--no-fund'], cwd=backend)
    run(['npm', 'run', 'typecheck'], cwd=backend)
    run(['npm', 'test'], cwd=backend)
    run(['npm', 'run', 'package:lambda'], cwd=backend)
    artifact = backend / 'build/lambda'
    if not (artifact / 'index.js').is_file():
        raise ValueError('Missing packaged Lambda handler')
    features = ROOT / 'infra/features'
    run(['npm', 'ci', '--no-audit', '--no-fund'], cwd=features)
    run(['npm', 'test'], cwd=features)
    run(['npm', 'run', 'build'], cwd=features)
    for name in ('staff', 'push'):
        package = ROOT / 'infra' / name
        run(['npm', 'ci', '--no-audit', '--no-fund'], cwd=package)
        run(['npm', 'test'], cwd=package)
        run(['npm', 'run', 'build'], cwd=package)
    generated = ARTIFACTS / 'reporting-template.json'
    generated.write_text(json.dumps(template_for(artifact), indent=2) + '\n')
    run(['sam', 'validate', '--lint', '-t', str(generated), '--region', REGION])
    print('Prepared backend commit:', commit)
    return source, generated, commit


def outputs_for(cf):
    return {item['OutputKey']: item['OutputValue'] for item in cf.describe_stacks(StackName=STACK)['Stacks'][0]['Outputs']}


def deploy(source, generated, commit, profile, publish_test_page=False):
    session = boto3.Session(profile_name=profile, region_name=REGION)
    identity = session.client('sts').get_caller_identity()
    plan = session.client('freetier').get_account_plan_state()
    print('Project plan:', plan['accountPlanType'])
    cf = session.client('cloudformation')
    existing = any(stack['StackName'] == STACK and stack['StackStatus'] != 'DELETE_COMPLETE'
                   for page in cf.get_paginator('list_stacks').paginate() for stack in page['StackSummaries'])
    origin = outputs_for(cf)['WebsiteUrl'] if existing else 'http://localhost:8000'
    env = {**os.environ, 'AWS_PROFILE': profile, 'AWS_DEFAULT_REGION': REGION, 'AWS_REGION': REGION, 'SAM_CLI_TELEMETRY': '0'}
    command = ['sam', 'deploy', '--template-file', str(generated), '--stack-name', STACK,
               '--region', REGION, '--profile', profile, '--resolve-s3', '--capabilities', 'CAPABILITY_IAM',
               '--no-confirm-changeset', '--no-fail-on-empty-changeset', '--parameter-overrides']
    run(command + ['AllowedOrigin=' + origin], env=env)
    outputs = outputs_for(cf)
    if outputs['WebsiteUrl'] != origin:
        run(command + ['AllowedOrigin=' + outputs['WebsiteUrl']], env=env)
    # B's seed verifies project identity + Region and refuses conflicting machine codes.
    # Temporary credentials go only to the child process; never print or persist them.
    credentials = session.get_credentials().get_frozen_credentials()
    seed_env = {**env, 'AWS_ACCESS_KEY_ID': credentials.access_key,
                'AWS_SECRET_ACCESS_KEY': credentials.secret_key,
                'AWS_SESSION_TOKEN': credentials.token or '',
                'SEED_AWS_ACCOUNT_ID': identity['Account'], 'SEED_AWS_REGION': REGION,
                'ROOMS_TABLE': outputs['RoomsTable'], 'MACHINES_TABLE': outputs['MachinesTable']}
    # The JS default provider may prefer a named profile over explicit env creds.
    seed_env.pop('AWS_PROFILE', None)
    seed_env.pop('AWS_DEFAULT_PROFILE', None)
    run(['npm', 'run', 'seed', '--', '--apply', '--confirm-demo'], cwd=source / 'backend', env=seed_env)
    from seed_hedrick import seed
    seed(session, outputs, apply=True)
    ensure_vapid(session, outputs)
    # Backend updates must not overwrite the integrated React frontend.
    if not existing or publish_test_page:
        with tempfile.TemporaryDirectory(prefix='laundry-reporting-site-') as temporary:
            site = Path(temporary) / 'site'
            shutil.copytree(ROOT / 'infra/reporting-frontend', site)
            (site / 'config.js').write_text('window.API_BASE_URL = ' + json.dumps(outputs['ApiUrl']) + ';\n')
            run(['aws', 's3', 'sync', str(site), 's3://' + outputs['WebsiteBucket'], '--cache-control', 'max-age=0,no-cache'], env=env)
        session.client('cloudfront').create_invalidation(DistributionId=outputs['DistributionId'], InvalidationBatch={
            'Paths': {'Quantity': 1, 'Items': ['/*']}, 'CallerReference': uuid.uuid4().hex})
    state = {key: value for key, value in outputs.items() if 'Secret' not in key}
    state.update(StackName=STACK, Region=REGION, BackendCommit=commit)
    lock = json.loads(LOCK.read_text())
    if lock.get('patch'):
        state['BackendPatchSha256'] = hashlib.sha256((ROOT / lock['patch']).read_bytes()).hexdigest()
    (ROOT / 'infra/reporting-state.json').write_text(json.dumps(state, indent=2) + '\n')
    print('Reporting API:', outputs['ApiUrl'])
    print('Reporting test page:', outputs['WebsiteUrl'])


def main():
    parser = argparse.ArgumentParser()
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument('--prepare-only', action='store_true')
    action.add_argument('--deploy', action='store_true')
    parser.add_argument('--profile', default='laundry-dev')
    parser.add_argument('--publish-test-page', action='store_true', help='Explicitly replace the frontend with the minimal API test page')
    args = parser.parse_args()
    source, generated, commit = prepare()
    if args.deploy:
        deploy(source, generated, commit, args.profile, args.publish_test_page)


if __name__ == '__main__':
    main()
