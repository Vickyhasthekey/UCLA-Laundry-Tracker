"""Build A's integrated React frontend and publish only to the reporting dev stack."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import uuid

import boto3

ROOT = Path(__file__).resolve().parents[1]
STACK = 'laundry-reporting-dev'
REGION = 'us-east-2'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--profile', default='laundry-dev')
    args = parser.parse_args()
    session = boto3.Session(profile_name=args.profile, region_name=REGION)
    session.client('sts').get_caller_identity()
    stack = session.client('cloudformation').describe_stacks(StackName=STACK)['Stacks'][0]
    if stack['StackStatus'] not in {'CREATE_COMPLETE', 'UPDATE_COMPLETE'}:
        raise ValueError('Reporting stack must be stable before publishing')
    outputs = {item['OutputKey']: item['OutputValue'] for item in stack['Outputs']}
    # Verify the origin before upload. Do not silently overwrite CORS settings.
    parameters = {item['ParameterKey']: item['ParameterValue'] for item in stack['Parameters']}
    if parameters.get('AllowedOrigin') != outputs['WebsiteUrl']:
        raise ValueError('CORS must allow the reporting website origin')
    env = {**os.environ, 'AWS_PROFILE': args.profile, 'AWS_DEFAULT_REGION': REGION,
           'VITE_API_BASE_URL': outputs['ApiUrl']}
    frontend = ROOT / 'frontend'
    subprocess.run(['npm', 'ci', '--no-audit', '--no-fund'], cwd=frontend, check=True)
    subprocess.run(['npm', 'run', 'test'], cwd=frontend, env=env, check=True)
    subprocess.run(['npm', 'run', 'lint'], cwd=frontend, env=env, check=True)
    subprocess.run(['npm', 'run', 'build'], cwd=frontend, env=env, check=True)
    build = frontend / 'dist'
    if not (build / 'index.html').is_file():
        raise ValueError('Missing production frontend build')
    # Hashed assets can be cached. Upload the entry point last and keep it fresh.
    destination = 's3://' + outputs['WebsiteBucket']
    # The service worker and manifest must update right away, like the entry point.
    fresh = ['index.html', 'sw.js', 'manifest.webmanifest']
    subprocess.run(['aws', 's3', 'sync', str(build), destination, *[a for f in fresh for a in ('--exclude', f)],
                    '--cache-control', 'public,max-age=31536000,immutable'], env=env, check=True)
    for name, kind in [('sw.js', 'text/javascript'), ('manifest.webmanifest', 'application/manifest+json')]:
        if (build / name).is_file():
            subprocess.run(['aws', 's3', 'cp', str(build / name), destination + '/' + name,
                            '--cache-control', 'no-cache,max-age=0', '--content-type', kind], env=env, check=True)
    subprocess.run(['aws', 's3', 'cp', str(build / 'index.html'), destination + '/index.html',
                    '--cache-control', 'no-cache,max-age=0', '--content-type', 'text/html'], env=env, check=True)
    session.client('cloudfront').create_invalidation(DistributionId=outputs['DistributionId'], InvalidationBatch={
        'Paths': {'Quantity': 1, 'Items': ['/*']}, 'CallerReference': uuid.uuid4().hex})
    public = {key: value for key, value in outputs.items() if 'Secret' not in key}
    public.update(StackName=STACK, Region=REGION, FrontendMode='reporting-react')
    (ROOT / 'infra/frontend-state.json').write_text(json.dumps(public, indent=2) + '\n')
    print('Frontend:', outputs['WebsiteUrl'])
    print('API:', outputs['ApiUrl'])


if __name__ == '__main__':
    main()
