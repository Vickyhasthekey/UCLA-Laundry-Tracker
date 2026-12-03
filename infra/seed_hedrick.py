"""Add the map inventory to the reporting stack without overwriting existing data.

Run with --apply to write; default is a read-only preflight.
"""
import argparse
import boto3
from botocore.exceptions import ClientError

REGION = 'us-east-2'
STACK = 'laundry-reporting-dev'
ROOM = 'hedrick-summit'


# Ported from the frontend's hard-coded Hedrick map (FloorMap.tsx) and text (sample.ts hedLoc/hedStack).
FLOOR_PLAN = {
    'width': 330, 'height': 360,
    'labels': [{'text': 'Folding', 'x': x, 'y': 6, 'w': 80} for x in (22, 130, 238)]
              + [{'text': 'Sinks', 'x': x, 'y': 334, 'w': 58} for x in (104, 170)],
    'aisles': [{'text': f'Aisle {i}', 'x': x, 'y': 46} for i, x in ((1, 61), (2, 170), (3, 274))],
    'outlines': [{'x': 238, 'y': 300, 'w': 84, 'h': 52}],
    'door': {'x': 8, 'y': 314},
}
COLS = [(8, [(1, 2), (3, 4), (5, 6)]), (82, [(7, 8), (9, 10), (11, 12)]), (120, [(13, 14), (15, 16), (17, 18)]),
        (188, [(19, 20), (21, 22), (23, 24)]), (226, [(25, 26), (27, 28), (29, 30)]),
        (290, [(31, 32), (33, 34), (35, 36), (37, 38), (39, 40)])]
ROWS_Y = [58, 106, 154, 202, 250]
MACHINE_LAYOUT = ('number', 'location', 'stack', 'spot', 'inventoryVerified')
ROOM_LAYOUT = ('floorPlan', 'layoutVerified')


def spots():
    positions = {}
    for x, pairs in COLS:
        for row, (top, bottom) in enumerate(pairs):
            positions[top] = {'x': x, 'y': ROWS_Y[row]}
            positions[bottom] = {'x': x, 'y': ROWS_Y[row] + 22}
    positions.update({41: {'x': 244, 'y': 306}, 42: {'x': 282, 'y': 306}, 43: {'x': 244, 'y': 328}, 44: {'x': 282, 'y': 328}})
    return positions


def location(n):
    if n > 40:
        return 'Corner stack'
    for limit, text in ((6, 'Aisle 1 · left wall'), (12, 'Aisle 1 · right side'), (18, 'Aisle 2 · left side'),
                        (24, 'Aisle 2 · right side'), (30, 'Aisle 3 · left side')):
        if n <= limit:
            return text
    return 'Aisle 3 · right wall'


def stack(n):
    if n > 40:
        return 'Stack 41–44'
    return f'Stack {n}/{n + 1} · top' if n % 2 else f'Stack {n - 1}/{n} · bottom'


def inventory():
    room = {'roomId': ROOM, 'hall': 'Hedrick Summit', 'name': 'Laundry Room', 'dataMode': 'demo',
            'floorPlan': FLOOR_PLAN, 'layoutVerified': False}
    positions = spots()
    machines = []
    for number in range(1, 45):
        kind = 'washer' if number <= 40 and number % 2 == 0 else 'dryer'
        code = f'hs-{number}'
        machines.append({'roomId': ROOM, 'machineId': f'{ROOM}:{code}', 'code': code,
                         'label': f'{kind.title()} {number}', 'type': kind, 'status': 'unknown',
                         'reason': 'No recent reports', 'lastReportAt': None, 'reportVersion': 0,
                         'dataMode': 'demo', 'number': number, 'location': location(number), 'stack': stack(number),
                         'spot': positions[number], 'inventoryVerified': False})
    return room, machines


def fill_missing(table, key, item, current, names):
    """Add layout attributes only where they're missing, so staff edits are never overwritten."""
    missing = [name for name in names if name not in current]
    if not missing:
        return False
    table.update_item(
        Key=key, ConditionExpression='attribute_exists(' + list(key)[-1] + ')',
        UpdateExpression='SET ' + ', '.join(f'#a{i} = if_not_exists(#a{i}, :v{i})' for i in range(len(missing))),
        ExpressionAttributeNames={f'#a{i}': name for i, name in enumerate(missing)},
        ExpressionAttributeValues={f':v{i}': item[name] for i, name in enumerate(missing)})
    return True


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
    found, current, extra = set(), {}, 0
    scan = {'ConsistentRead': True}
    while True:
        page = machines.scan(**scan)
        for item in page.get('Items', []):
            candidate = expected.get(item.get('code'))
            if candidate:
                # Staff may edit type, label and layout; only the identity has to match.
                if any(item.get(key) != candidate[key] for key in ('roomId', 'machineId')):
                    raise ValueError('Conflicting machine code: ' + item['code'])
                found.add(item['code'])
                current[item['code']] = item
            elif item.get('roomId') == ROOM:
                extra += 1  # added by staff through POST /admin/machines
        if not page.get('LastEvaluatedKey'):
            break
        scan['ExclusiveStartKey'] = page['LastEvaluatedKey']
    pending = [item for item in items if item['code'] not in found]
    print(f'Hedrick preflight: 44 machines, {len(found)} existing, {len(pending)} to add, '
          f'{extra} added by staff. Reports are untouched.')
    if not apply:
        return
    filled = sum(fill_missing(machines, {'roomId': item['roomId'], 'machineId': item['machineId']}, item,
                              current[item['code']], MACHINE_LAYOUT) for item in items if item['code'] in found)
    if existing_room:
        filled += fill_missing(rooms, {'roomId': ROOM}, room, existing_room, ROOM_LAYOUT)
    for table, item, key in [(machines, item, 'machineId') for item in pending] + ([] if existing_room else [(rooms, room, 'roomId')]):
        try:
            table.put_item(Item=item, ConditionExpression=f'attribute_not_exists({key})')
        except ClientError as error:
            if error.response['Error']['Code'] != 'ConditionalCheckFailedException':
                raise
            existing = table.get_item(Key={name: item[name] for name in ('roomId', 'machineId') if name in item}, ConsistentRead=True).get('Item')
            if not existing or any(existing.get(name) != item[name] for name in ('roomId', 'code') if name in item):
                raise ValueError('Concurrent seed conflict') from error
    print(f'Hedrick inventory ready. Layout filled on {filled} existing records. No reports or sample machine conditions were inserted.')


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
