"""Guard the additive seed against resetting reports' machine state or code conflicts."""
import sys
from pathlib import Path
import unittest
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from seed_hedrick import seed, inventory, REGION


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


if __name__ == '__main__':
    unittest.main()
