const BASE = 'https://us-central1-washmobilepay.cloudfunctions.net';
export async function washRequest(path, params, fetcher = fetch) {
  const url = new URL(BASE + path);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetcher(url, { headers: { provider: 'kiosoft' }, signal: AbortSignal.timeout(6000), redirect: 'error' });
  if (!response.ok) throw new Error('WASH service unavailable');
  const raw = await response.text();
  if (raw.length > 500000) throw new Error('WASH response too large');
  const data = JSON.parse(raw);
  if (data.status !== undefined && ![200, '200', 'ok'].includes(data.status)) throw new Error('WASH rejected request');
  return data;
}
export async function lookupLocation(siteCode, fetcher) {
  if (!/^[A-Z0-9]{4,20}$/.test(siteCode)) throw new Error('Invalid site code');
  const { location } = await washRequest('/locations', { srcode: siteCode }, fetcher);
  const uln = String(location?.uln || '').trim();
  if (!/^[A-Z0-9-]{3,40}$/i.test(uln)) throw new Error('Location not found');
  return { uln, name: String(location.location_name || '').slice(0, 120) };
}
export function normalizeWash(data) {
  if (!data?.data || typeof data.data !== 'object' || Array.isArray(data.data)) throw new Error('Invalid WASH response');
  const seen = new Set(), machines = [];
  for (const floor of Object.values(data.data)) {
    if (!Array.isArray(floor?.machines)) throw new Error('Invalid WASH floor');
    for (const m of floor.machines) {
      if (typeof m.bt_name !== 'string' || !['washer', 'dryer'].includes(m.type)) continue;
      if (seen.has(m.bt_name)) continue;
      seen.add(m.bt_name);
      machines.push({ btName: m.bt_name, number: String(m.machine_number), type: m.type,
        status: ['available','in_use','out_of_service'].includes(m.status) ? m.status : 'unknown' });
    }
  }
  // No last_user, payment data, or unreliable cycle countdown is returned.
  return machines;
}
export async function loadAvailability(config, fetcher) {
  const location = await lookupLocation(config.siteCode, fetcher);
  const rows = normalizeWash(await washRequest('/get_machine_status_v1', { uln: location.uln }, fetcher));
  const machines = {};
  for (const [code, mapping] of Object.entries(config.machines)) {
    const machine = rows.find(row => row.btName === mapping.btName && row.type === mapping.type);
    machines[code] = machine?.status || 'unknown';
  }
  return { state: 'connected', source: 'WASH Connect', fetchedAt: new Date().toISOString(), machines };
}
