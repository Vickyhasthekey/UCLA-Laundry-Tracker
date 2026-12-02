"""Add the map inventory to the reporting stack without overwriting existing data.

Run with --apply to write; default is a read-only preflight.
"""
import argparse
import boto3
from botocore.exceptions import ClientError

REGION = 'us-east-2'
STACK = 'laundry-reporting-dev'
ROOM = 'hedrick-summit'


def inventory():
    room = {'roomId': ROOM, 'hall': 'Hedrick Summit', 'name': 'Laundry Room', 'dataMode': 'demo', 'layoutVerified': False}
    machines = []
    for number in range(1, 45):
        kind = 'washer' if number <= 40 and number % 2 == 0 else 'dryer'
        code = f'hs-{number}'
        machines.append({'roomId': ROOM, 'machineId': f'{ROOM}:{code}', 'code': code,
                         'label': f'{kind.title()} {number}', 'type': kind, 'status': 'unknown',
                         'reason': 'No recent reports', 'lastReportAt': None, 'reportVersion': 0,
                         'dataMode': 'demo', 'inventoryVerified': False})
    return room, machines


def seed(session, outputs, apply=False):
    if session.region_name != REGION:
        raise ValueError('Hedrick seed must use the project Region us-east-2')
    account = session.client('sts').get_caller_identity()['Account']
    db = session.resource('dynamodb')
    rooms, machines = db.Table(outputs['RoomsTable']), db.Table(outputs['MachinesTable'])
    for table, logical in [(rooms, 'Rooms'), (machines, 'Machines')]:
        if not table.name.startswith(f'{STACK}-{logical}-') or table.table_arn.split(':')[4] != account:
            raise ValueError('Refusing to seed outside the reporting development stack')
    room, items = inventory()
    existing_room = rooms.get_item(Key={'roomId': ROOM}, ConsistentRead=True).get('Item')
    if existing_room and existing_room.get('hall') != room['hall']:
        raise ValueError('Conflicting Hedrick room record')
    expected = {item['code']: item for item in items}
    found = set()
    scan = {'ConsistentRead': True}
    while True:
        page = machines.scan(**scan)
        for item in page.get('Items', []):
            candidate = expected.get(item.get('code'))
            if candidate:
                if any(item.get(key) != candidate[key] for key in ('roomId', 'machineId', 'type', 'label')):
                    raise ValueError('Conflicting machine code: ' + item['code'])
                found.add(item['code'])
            if item.get('roomId') == ROOM and item.get('code') not in expected:
                raise ValueError('Unexpected machine in Hedrick room; review before seeding')
        if not page.get('LastEvaluatedKey'):
            break
        scan['ExclusiveStartKey'] = page['LastEvaluatedKey']
    pending = [item for item in items if item['code'] not in found]
    print(f'Hedrick preflight: 44 machines, {len(found)} existing, {len(pending)} to add. Reports are untouched.')
    if not apply:
        return
    for table, item, key in [(machines, item, 'machineId') for item in pending] + ([] if existing_room else [(rooms, room, 'roomId')]):
        try:
            table.put_item(Item=item, ConditionExpression=f'attribute_not_exists({key})')
        except ClientError as error:
            if error.response['Error']['Code'] != 'ConditionalCheckFailedException':
                raise
            current = table.get_item(Key={name: item[name] for name in ('roomId', 'machineId') if name in item}, ConsistentRead=True).get('Item')
            if not current or any(current.get(name) != item[name] for name in ('roomId', 'code', 'type') if name in item):
                raise ValueError('Concurrent seed conflict') from error
    print('Hedrick inventory ready. No reports or sample machine conditions were inserted.')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    session = boto3.Session(profile_name='laundry-dev', region_name=REGION)
    print('Project plan:', session.client('freetier').get_account_plan_state()['accountPlanType'])
    stack = session.client('cloudformation').describe_stacks(StackName=STACK)['Stacks'][0]
    if stack['StackStatus'] not in ('CREATE_COMPLETE', 'UPDATE_COMPLETE'):
        raise ValueError('Reporting stack is not stable')
    outputs = {item['OutputKey']: item['OutputValue'] for item in stack['Outputs']}
    seed(session, outputs, apply=args.apply)


if __name__ == '__main__':
    main()
