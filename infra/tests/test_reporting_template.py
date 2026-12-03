import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('reporting', ROOT / 'infra/reporting.py')
reporting = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reporting)


class ReportingTemplateTests(unittest.TestCase):
    def setUp(self):
        self.base = reporting.yaml.load((ROOT / 'infra/template.yaml').read_text(), Loader=reporting.TemplateLoader)
        self.template = reporting.template_for(Path('/tmp/reporting-artifact'))

    def test_data_resources_are_unchanged(self):
        for name in ['Rooms', 'Machines', 'Reports', 'RateLimits', 'DeviceHashSecret', 'WebsiteBucket']:
            self.assertEqual(self.template['Resources'][name], self.base['Resources'][name])

    def test_node_artifact_and_contract_routes(self):
        backend = self.template['Resources']['Backend']['Properties']
        self.assertEqual(backend['Runtime'], 'nodejs22.x')
        self.assertEqual(backend['Handler'], 'index.handler')
        self.assertEqual(backend['CodeUri'], '/tmp/reporting-artifact')
        routes = {(x['Properties']['Method'], x['Properties']['Path']) for x in backend['Events'].values()}
        self.assertEqual(routes, {('GET', '/health'), ('GET', '/rooms'), ('GET', '/rooms/{roomId}/machines'), ('GET', '/machines/{code}'), ('POST', '/machines/{code}/reports'), ('DELETE', '/reports/{id}')})

    def test_no_cross_region_or_plaintext_secret(self):
        self.assertEqual(reporting.REGION, 'us-east-2')
        self.assertNotEqual(reporting.STACK, 'laundry-dev')
        environment = self.template['Resources']['Backend']['Properties']['Environment']['Variables']
        self.assertEqual(environment['DEVICE_HASH_SECRET_ARN'], {'Ref': 'DeviceHashSecret'})
        self.assertNotIn('DEVICE_HASH_SECRET', environment)
        # Resolving YAML intrinsics creates valid JSON without dropping the reference.
        encoded = json.dumps(self.template)
        self.assertIn('Fn::GetAtt', encoded)


if __name__ == '__main__':
    unittest.main()
