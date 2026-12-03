import { validateInput } from './tips.mjs';
import { cacheKey, withEvidence } from './evidence.mjs';
/**
 * evidence(machine): this machine's report counts for the prompt (or null).
 * cache: { get(key), put(key, tips) } for tag-only questions; remaining(device, ip): AI tips left today.
 * All three are optional so the AI still works if they fail.
 */
export function createApp({ machine, consume, generate, availability, evidence = async () => null, cache = null, remaining = async () => null }) {
  return async event => {
    const respond = (statusCode, body) => ({ statusCode, headers: {'content-type':'application/json','cache-control':'no-store'}, body:JSON.stringify(body) });
    try {
      const method = event.requestContext?.http?.method;
      if (method === 'GET' && event.pathParameters?.roomId) {
        return respond(200, await availability(event.pathParameters.roomId));
      }
      if (method !== 'POST' || event.rawPath !== '/clothes-tips') return respond(404,{message:'Not found'});
      const device = Object.entries(event.headers || {}).find(([key]) => key.toLowerCase() === 'x-device-id')?.[1];
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(device || '')) return respond(400,{message:'A valid device ID is required'});
      if (event.isBase64Encoded || typeof event.body !== 'string' || event.body.length > 4000) return respond(400,{message:'Invalid request body'});
      let input;
      try { input = validateInput(JSON.parse(event.body)); } catch (e) { return respond(400,{message:e instanceof SyntaxError ? 'Invalid JSON' : e.message}); }
      const m = await machine(input.machineId);
      if (!m) return respond(404,{message:'Machine not found'});
      const ip = event.requestContext.http.sourceIp || 'unknown';
      const ev = await evidence(m).catch(() => null);
      const key = cache ? cacheKey(m.type, input, ev) : null;
      const left = () => remaining(device, ip).catch(() => null);
      // A repeat of a recent tag-only question: same answer, no model call, no quota used.
      const hit = key ? await cache.get(key).catch(() => null) : null;
      if (hit) return respond(200, { ...withEvidence(hit, ev), cached: true, remainingToday: await left() });
      if (!await consume(device, ip)) return respond(429,{message:'AI request limit reached. Please try again later.', remainingToday: 0});
      const tips = await generate(m.type, input, ev);
      if (key) await cache.put(key, tips).catch(() => {});
      return respond(200, { ...withEvidence(tips, ev), cached: false, remainingToday: await left() });
    } catch (error) {
      // Never log clothing descriptions, device IDs, IPs, or model responses.
      console.error(JSON.stringify({event:'feature_error',name:error?.name || 'Error'}));
      return respond(503,{message:'Suggestions are temporarily unavailable. Please check the clothing care labels and try again later.'});
    }
  };
}
