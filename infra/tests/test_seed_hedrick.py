"""Guard the additive seed against resetting reports' machine state or code conflicts."""
import os
import sys
from decimal import Decimal
from pathlib import Path
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import boto3
from moto import mock_aws

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from seed_hedrick import seed, inventory, REGION, FLOOR_PLAN


class Table:
    def __init__(self, name, key):
        self.name, self.key = name, key
        self.table_arn = f'arn:aws:dynamodb:us-east-2:123456789012:table/{name}'
        self.items, self.writes = {}, 0

    def get_item(self, Key, **_):
        item = self.items.get(Key[self.key])
        return {'Item': dict(item)} if item else {}

    def scan(self, **_):
        return {'Items': list(self.items.values())}

    def put_item(self, Item, ConditionExpression):
        assert ConditionExpression == f'attribute_not_exists({self.key})'
        assert Item[self.key] not in self.items
        self.items[Item[self.key]] = dict(Item)
        self.writes += 1


class SeedTests(unittest.TestCase):
    def setUp(self):
        self.rooms = Table('laundry-reporting-dev-Rooms-test', 'roomId')
        self.machines = Table('laundry-reporting-dev-Machines-test', 'machineId')
        self.outputs = {'RoomsTable': self.rooms.name, 'MachinesTable': self.machines.name}
        self.session = SimpleNamespace(region_name=REGION,
            client=lambda _: SimpleNamespace(get_caller_identity=lambda: {'Account': '123456789012'}),
            resource=lambda _: SimpleNamespace(Table=lambda name: self.rooms if name == self.rooms.name else self.machines))

    def test_inventory_contains_no_fake_reports_or_conditions(self):
        _, machines = inventory()
        self.assertEqual(len(machines), 44)
        self.assertEqual(sum(m['type'] == 'washer' for m in machines), 20)
        self.assertTrue(all(m['status'] == 'unknown' and m['lastReportAt'] is None for m in machines))

    def test_default_is_read_only(self):
        seed(self.session, self.outputs)
        self.assertEqual(self.rooms.writes + self.machines.writes, 0)

    def test_repeat_run_preserves_report_derived_machine_state(self):
        seed(self.session, self.outputs, apply=True)
        item = next(iter(self.machines.items.values()))
        item.update(status='broken', reportVersion=7, lastReportAt='2026-12-02T00:00:00Z')
        seed(self.session, self.outputs, apply=True)
        self.assertEqual(self.rooms.writes, 1)
        self.assertEqual(self.machines.writes, 44)
        self.assertEqual(item['status'], 'broken')
        self.assertEqual(item['reportVersion'], 7)

    def test_inventory_has_the_frontend_map_layout(self):
        room, machines = inventory()
        self.assertEqual(room['floorPlan']['width'], 330)
        self.assertEqual(room['floorPlan']['height'], 360)
        self.assertFalse(room['layoutVerified'])
        by_number = {m['number']: m for m in machines}
        self.assertEqual(by_number[1]['spot'], {'x': 8, 'y': 58})
        self.assertEqual(by_number[2]['spot'], {'x': 8, 'y': 80})
        self.assertEqual(by_number[39]['spot'], {'x': 290, 'y': 250})
        self.assertEqual(by_number[44]['spot'], {'x': 282, 'y': 328})
        self.assertEqual(by_number[13]['location'], 'Aisle 2 · left side')
        self.assertEqual(by_number[13]['stack'], 'Stack 13/14 · top')
        self.assertEqual(by_number[14]['stack'], 'Stack 13/14 · bottom')
        self.assertEqual(by_number[42]['stack'], 'Stack 41–44')
        self.assertEqual(len({(m['spot']['x'], m['spot']['y']) for m in machines}), 44)
        self.assertTrue(all(not m['inventoryVerified'] for m in machines))
        # Every tile fits inside the plan.
        self.assertTrue(all(0 <= m['spot']['x'] <= 330 - 32 and 0 <= m['spot']['y'] <= 360 - 20 for m in machines))

    def test_staff_edited_type_and_label_do_not_abort(self):
        seed(self.session, self.outputs, apply=True)
        self.machines.items['hedrick-summit:hs-12'].update(type='dryer', label='Dryer 12')
        self.machines.items['hedrick-summit:hs-45'] = {'code': 'hs-45', 'roomId': 'hedrick-summit', 'machineId': 'hedrick-summit:hs-45', 'type': 'washer'}
        seed(self.session, self.outputs, apply=True)
        self.assertEqual(self.machines.items['hedrick-summit:hs-12']['type'], 'dryer')
        self.assertEqual(self.machines.writes, 44)

    def test_conflicting_code_stops_before_any_write(self):
        self.machines.items['other:hs-12'] = {'code': 'hs-12', 'roomId': 'other', 'machineId': 'other:hs-12', 'type': 'washer', 'label': 'Washer 12'}
        with self.assertRaisesRegex(ValueError, 'Conflicting machine code'):
            seed(self.session, self.outputs, apply=True)
        self.assertEqual(self.rooms.writes + self.machines.writes, 0)

    def test_wrong_region_is_rejected(self):
        self.session.region_name = 'us-west-2'
        with self.assertRaises(ValueError):
            seed(self.session, self.outputs, apply=True)
        self.assertEqual(self.rooms.writes + self.machines.writes, 0)


@mock_aws
class SeedLayoutTests(unittest.TestCase):
    """Real DynamoDB expression semantics (moto): layout fills gaps but never overwrites staff edits."""

    def setUp(self):
        self.env = patch.dict(os.environ, {'AWS_ACCESS_KEY_ID': 'testing', 'AWS_SECRET_ACCESS_KEY': 'testing', 'AWS_DEFAULT_REGION': REGION})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.session = boto3.Session(region_name=REGION)
        db = self.session.resource('dynamodb')
        self.rooms = db.create_table(TableName='laundry-reporting-dev-Rooms-ABC', BillingMode='PAY_PER_REQUEST',
            AttributeDefinitions=[{'AttributeName': 'roomId', 'AttributeType': 'S'}],
            KeySchema=[{'AttributeName': 'roomId', 'KeyType': 'HASH'}])
        self.machines = db.create_table(TableName='laundry-reporting-dev-Machines-ABC', BillingMode='PAY_PER_REQUEST',
            AttributeDefinitions=[{'AttributeName': n, 'AttributeType': 'S'} for n in ('roomId', 'machineId')],
            KeySchema=[{'AttributeName': 'roomId', 'KeyType': 'HASH'}, {'AttributeName': 'machineId', 'KeyType': 'RANGE'}])
        self.outputs = {'RoomsTable': self.rooms.name, 'MachinesTable': self.machines.name}

    def machine(self, code):
        return self.machines.get_item(Key={'roomId': 'hedrick-summit', 'machineId': 'hedrick-summit:' + code})['Item']

    def seed_legacy(self):
        """The inventory as deployed before layout attributes existed."""
        room, machines = inventory()
        self.rooms.put_item(Item={k: v for k, v in room.items() if k != 'floorPlan'} | {'layoutVerified': False})
        for item in machines:
            self.machines.put_item(Item={k: v for k, v in item.items() if k not in ('number', 'location', 'stack', 'spot')})

    def test_fresh_seed_writes_layout(self):
        seed(self.session, self.outputs, apply=True)
        self.assertEqual(self.machine('hs-13')['spot'], {'x': Decimal(120), 'y': Decimal(58)})
        room = self.rooms.get_item(Key={'roomId': 'hedrick-summit'})['Item']
        self.assertEqual(room['floorPlan']['door'], {'x': Decimal(8), 'y': Decimal(314)})
        self.assertEqual(len(room['floorPlan']['labels']), len(FLOOR_PLAN['labels']))

    def test_existing_records_get_missing_layout_only(self):
        self.seed_legacy()
        # Staff edits made before this deploy, plus report-derived state.
        self.machines.update_item(Key={'roomId': 'hedrick-summit', 'machineId': 'hedrick-summit:hs-13'},
            UpdateExpression='SET #t = :t, label = :l, spot = :s, #loc = :loc, inventoryVerified = :v, #st = :b, reportVersion = :rv',
            ExpressionAttributeNames={'#t': 'type', '#loc': 'location', '#st': 'status'},
            ExpressionAttributeValues={':t': 'washer', ':l': 'Washer 13', ':s': None, ':loc': 'By the door', ':v': True, ':b': 'broken', ':rv': 9})
        self.machines.put_item(Item={'roomId': 'hedrick-summit', 'machineId': 'hedrick-summit:hs-45', 'code': 'hs-45', 'type': 'washer',
                                     'label': 'Washer 45', 'number': 45})
        self.rooms.update_item(Key={'roomId': 'hedrick-summit'}, UpdateExpression='SET layoutVerified = :t', ExpressionAttributeValues={':t': True})

        seed(self.session, self.outputs, apply=True)

        edited = self.machine('hs-13')
        self.assertEqual((edited['type'], edited['label'], edited['spot'], edited['location'], edited['inventoryVerified']),
                         ('washer', 'Washer 13', None, 'By the door', True))
        self.assertEqual((edited['status'], edited['reportVersion']), ('broken', 9))
        self.assertEqual((edited['number'], edited['stack']), (13, 'Stack 13/14 · top'), 'missing attributes are filled')
        untouched = self.machine('hs-14')
        self.assertEqual((untouched['spot'], untouched['location']), ({'x': 120, 'y': 80}, 'Aisle 2 · left side'))
        self.assertNotIn('spot', self.machine('hs-45'))
        room = self.rooms.get_item(Key={'roomId': 'hedrick-summit'})['Item']
        self.assertTrue(room['layoutVerified'])
        self.assertEqual(room['floorPlan']['width'], 330)

        # A second deploy changes nothing.
        before = self.machines.scan()['Items']
        seed(self.session, self.outputs, apply=True)
        self.assertEqual(sorted(before, key=lambda i: i['machineId']), sorted(self.machines.scan()['Items'], key=lambda i: i['machineId']))

    def test_machine_moved_to_another_room_still_aborts(self):
        self.machines.put_item(Item={'roomId': 'rieber-hall', 'machineId': 'rieber-hall:hs-3', 'code': 'hs-3', 'type': 'dryer', 'label': 'Dryer 3'})
        with self.assertRaisesRegex(ValueError, 'Conflicting machine code'):
            seed(self.session, self.outputs, apply=True)
        self.assertEqual(self.machines.scan()['Count'], 1)


if __name__ == '__main__':
    unittest.main()
