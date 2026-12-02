"""Verify the isolated reporting stack; writes and soft-undoes one demo report."""
import json
from pathlib import Path
import time
import uuid

from verify import request

ROOT = Path(__file__).resolve().parent


def main():
    state = json.loads((ROOT / 'reporting-state.json').read_text())
    if state.get('StackName') != 'laundry-reporting-dev' or state.get('Region') != 'us-east-2':
        raise ValueError('Refusing to write outside the isolated reporting development stack')
    api, site = state['ApiUrl'], state['WebsiteUrl']
    device = str(uuid.uuid4())
    headers = {'Content-Type': 'application/json', 'X-Device-Id': device}
    checks = []

    def check(name, passed):
        if not passed:
            raise AssertionError(name)
        checks.append(name)
        print('PASS:', name, flush=True)

    def call(path, method='GET', body=None, custom_headers=None):
        status, response_headers, raw = request(api + path, method, body, headers if custom_headers is None else custom_headers)
        return status, response_headers, json.loads(raw) if raw else None

    check('health', call('/health')[0] == 200)
    code, _, body = call('/rooms')
    check('rooms contract', code == 200 and any(room['roomId'] == 'r-demo' for room in body['rooms']))
    code, _, body = call('/rooms/r-demo/machines')
    check('seeded inventory and summary', code == 200 and len(body['machines']) == 4 and 'summary' in body)
    check('unknown machine', call('/machines/missing')[0] == 404)
    machine = '/machines/rw15'
    _, _, initial = call(machine)
    initially_empty = not initial['recentReports']
    check('missing device rejected', call(machine + '/reports', 'POST', {'outcome': 'problem', 'symptom': 'wont_start'}, {})[0] == 400)
    check('old frontend contract rejected', call(machine + '/reports', 'POST', {'reason': 'wont_start'})[0] == 400)
    check('honeypot rejected', call(machine + '/reports', 'POST', {'outcome': 'problem', 'symptom': 'wont_start', 'honeypot': 'spam'})[0] == 400)
    code, _, body = call(machine + '/reports', 'POST', {'outcome': 'worked_fine', 'setting': 'cold', 'honeypot': ''})
    check('report and updated machine returned', code == 201 and body['machine']['code'] == 'rw15' and body['report']['outcome'] == 'worked_fine')
    report_id = body['report']['id']
    try:
        code, _, body = call(machine)
        check('report visible and status valid', code == 200 and any(report['id'] == report_id for report in body['recentReports']) and body['machine']['status'] in {'works', 'caution', 'broken', 'unknown'})
        if initially_empty:
            check('successful evidence changes status to works', body['machine']['status'] == 'works')
        check('hashes not exposed', 'deviceHash' not in json.dumps(body) and device not in json.dumps(body))
        check('cooldown returns structured error', call(machine + '/reports', 'POST', {'outcome': 'problem', 'symptom': 'wont_start'})[0] == 429)
        other = {'X-Device-Id': str(uuid.uuid4())}
        # ByReportId is eventually consistent; allow its index to catch up before testing ownership.
        for attempt in range(8):
            code, _, _ = call('/reports/' + report_id, 'DELETE', custom_headers=other)
            if code != 404:
                break
            time.sleep(0.5)
        check('other device cannot undo', code == 403)
    finally:
        # Avoid leaving active synthetic evidence if a later assertion fails.
        code, _, body = call('/reports/' + report_id, 'DELETE')
        check('owner undo', code == 200 and body.get('undone') is True)
    check('undo is idempotent', call('/reports/' + report_id, 'DELETE')[0] == 200)
    code, _, body = call(machine)
    check('undone report excluded', code == 200 and all(report['id'] != report_id for report in body['recentReports']))
    if initially_empty:
        check('undo restores unknown without evidence', body['machine']['status'] == 'unknown')
    check('undo does not reset cooldown', call(machine + '/reports', 'POST', {'outcome': 'worked_fine', 'setting': 'cold'})[0] == 429)
    preflight = {'Origin': site, 'Access-Control-Request-Method': 'DELETE', 'Access-Control-Request-Headers': 'x-device-id'}
    code, cors, _ = request(api + '/reports/test', 'OPTIONS', headers=preflight)
    cors = {key.lower(): value for key, value in cors.items()}
    check('undo CORS and device header allowed', code in (200, 204) and cors.get('access-control-allow-origin') == site and 'DELETE' in cors.get('access-control-allow-methods', ''))
    preflight['Origin'] = 'https://untrusted.example'
    _, cors, _ = request(api + '/reports/test', 'OPTIONS', headers=preflight)
    check('other origin not permitted', not any(key.lower() == 'access-control-allow-origin' for key in cors))
    code, _, body = request(site)
    check('reporting frontend hosted', code == 200 and ('Reporting integration test' in body or '<title>UCLA Laundry Tracker</title>' in body))
    check('original demo still available', request('https://fq3o8fahel.execute-api.us-east-2.amazonaws.com/health')[0] == 200)
    (ROOT / 'reporting-results.json').write_text(json.dumps({'result': 'PASS', 'checks': checks, 'backendCommit': state['BackendCommit']}, indent=2) + '\n')


if __name__ == '__main__':
    main()
