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

    def staff_events(self):
        return {(e['Properties']['Method'], e['Properties']['Path']): e['Properties']
                for e in self.template['Resources']['Staff']['Properties']['Events'].values()}

    def test_staff_routes_require_the_jwt_authorizer_except_public_ones(self):
        events = self.staff_events()
        self.assertEqual(set(events), {('GET', '/staff-config'), ('GET', '/rooms/{roomId}/layout'), ('GET', '/admin/me'),
                                       ('GET', '/admin/reports'), ('PATCH', '/admin/reports/{id}'),
                                       ('PATCH', '/admin/machines/{code}'), ('POST', '/admin/machines/{code}/fixed'),
                                       ('POST', '/admin/machines')})
        for (method, path), properties in events.items():
            self.assertEqual(properties['ApiId'], {'Ref': 'Api'})
            if path.startswith('/admin'):
                self.assertEqual(properties.get('Auth'), {'Authorizer': 'StaffJwt'}, path)
            else:
                self.assertNotIn('Auth', properties, path)
        # Nothing else on the API is behind the staff authorizer, and there is no default authorizer.
        for name in ['Backend', 'Features']:
            for event in self.template['Resources'][name]['Properties']['Events'].values():
                self.assertNotIn('Auth', event['Properties'])
                self.assertFalse(event['Properties']['Path'].startswith('/admin'))
        auth = self.template['Resources']['Api']['Properties']['Auth']
        self.assertNotIn('DefaultAuthorizer', auth)
        jwt = auth['Authorizers']['StaffJwt']
        self.assertEqual(jwt['IdentitySource'], '$request.header.Authorization')
        self.assertEqual(jwt['JwtConfiguration']['audience'], [{'Ref': 'StaffUserPoolClient'}])
        self.assertEqual(jwt['JwtConfiguration']['issuer'], {'Fn::Sub': 'https://cognito-idp.${AWS::Region}.amazonaws.com/${StaffUserPool}'})

    def test_cors_allows_patch_and_authorization(self):
        cors = self.template['Resources']['Api']['Properties']['CorsConfiguration']
        self.assertEqual(cors['AllowMethods'], ['GET', 'POST', 'DELETE', 'PATCH', 'OPTIONS'])
        self.assertEqual(cors['AllowHeaders'], ['content-type', 'X-Device-Id', 'Authorization'])
        self.assertEqual(cors['AllowOrigins'], [{'Ref': 'AllowedOrigin'}])

    def test_staff_function_is_least_privilege(self):
        staff = self.template['Resources']['Staff']['Properties']
        self.assertEqual((staff['Runtime'], staff['Handler'], staff['Timeout'], staff['MemorySize']), ('nodejs22.x', 'index.handler', 15, 256))
        self.assertEqual(staff['CodeUri'], str(ROOT / 'infra/staff/build'))
        grants = {json.dumps(s['Resource'], sort_keys=True): set(s['Action']) for s in staff['Policies'][0]['Statement']}
        self.assertEqual(grants, {
            json.dumps({'Fn::GetAtt': ['Rooms', 'Arn']}): {'dynamodb:GetItem', 'dynamodb:UpdateItem'},
            json.dumps({'Fn::GetAtt': ['Machines', 'Arn']}): {'dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:PutItem'},
            json.dumps({'Fn::Sub': '${Machines.Arn}/index/ByCode'}): {'dynamodb:Query'},
            json.dumps({'Fn::GetAtt': ['Reports', 'Arn']}): {'dynamodb:Scan', 'dynamodb:Query', 'dynamodb:UpdateItem'},
            json.dumps({'Fn::Sub': '${Reports.Arn}/index/ByReportId'}): {'dynamodb:Query'}})
        self.assertTrue(all(s['Effect'] == 'Allow' for s in staff['Policies'][0]['Statement']))
        env = staff['Environment']['Variables']
        self.assertEqual(set(env), {'ROOMS_TABLE', 'MACHINES_TABLE', 'REPORTS_TABLE', 'STAFF_AUTH_DOMAIN', 'STAFF_CLIENT_ID'})
        self.assertEqual(self.template['Resources']['StaffLogs']['Properties'],
                         {'LogGroupName': {'Fn::Sub': '/aws/lambda/${Staff}'}, 'RetentionInDays': 7})

    def test_staff_cognito_resources_and_outputs(self):
        resources = self.template['Resources']
        pool = resources['StaffUserPool']['Properties']
        self.assertEqual(resources['StaffUserPool']['Type'], 'AWS::Cognito::UserPool')
        self.assertTrue(pool['AdminCreateUserConfig']['AllowAdminCreateUserOnly'])
        self.assertEqual(pool['UsernameAttributes'], ['email'])
        self.assertEqual(pool['AutoVerifiedAttributes'], ['email'])
        self.assertGreaterEqual(pool['Policies']['PasswordPolicy']['MinimumLength'], 12)
        client = resources['StaffUserPoolClient']['Properties']
        self.assertFalse(client['GenerateSecret'])
        self.assertTrue(client['AllowedOAuthFlowsUserPoolClient'])
        self.assertEqual(client['AllowedOAuthFlows'], ['code'])
        self.assertEqual(client['AllowedOAuthScopes'], ['openid', 'email'])
        self.assertEqual(client['SupportedIdentityProviders'], ['COGNITO'])
        self.assertEqual(client['ExplicitAuthFlows'], ['ALLOW_REFRESH_TOKEN_AUTH'])
        urls = [{'Fn::Sub': 'https://${Distribution.DomainName}/admin'}, 'http://localhost:5175/admin', 'http://localhost:5177/admin']
        self.assertEqual(client['CallbackURLs'], urls)
        self.assertEqual(client['LogoutURLs'], urls)
        self.assertIn('Distribution', self.template['Resources'])
        domain = resources['StaffUserPoolDomain']['Properties']
        self.assertEqual(domain['Domain'], {'Fn::Sub': 'laundry-staff-${AWS::AccountId}'})
        self.assertNotIn('CustomDomainConfig', domain)
        outputs = self.template['Outputs']
        self.assertEqual(outputs['StaffUserPoolId'], {'Value': {'Ref': 'StaffUserPool'}})
        self.assertEqual(outputs['StaffClientId'], {'Value': {'Ref': 'StaffUserPoolClient'}})
        self.assertEqual(outputs['StaffAuthDomain'], {'Value': {'Fn::Sub': 'https://${StaffUserPoolDomain}.auth.${AWS::Region}.amazoncognito.com'}})
        self.assertEqual(outputs['StaffFunction'], {'Value': {'Ref': 'Staff'}})
        env = resources['Staff']['Properties']['Environment']['Variables']
        self.assertEqual(env['STAFF_AUTH_DOMAIN'], outputs['StaffAuthDomain']['Value'])
        self.assertEqual(env['STAFF_CLIENT_ID'], {'Ref': 'StaffUserPoolClient'})

    def test_base_template_is_not_mutated(self):
        reporting.template_for(Path('/tmp/again'))
        base = reporting.yaml.load((ROOT / 'infra/template.yaml').read_text(), Loader=reporting.TemplateLoader)
        self.assertNotIn('Auth', base['Resources']['Api']['Properties'])
        self.assertEqual(base['Resources']['Api']['Properties']['CorsConfiguration']['AllowMethods'], ['GET', 'POST', 'DELETE', 'OPTIONS'])
        self.assertEqual(self.template['Resources']['Api']['Properties']['CorsConfiguration']['AllowMethods'].count('PATCH'), 1)


if __name__ == '__main__':
    unittest.main()
