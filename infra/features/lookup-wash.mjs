// Run: node infra/features/lookup-wash.mjs <site-code>. No login is used.
import { lookupLocation, washRequest, normalizeWash } from './src/wash.mjs';
const siteCode=process.argv[2]?.trim().toUpperCase();
try {
  const location=await lookupLocation(siteCode || '');
  const machines=normalizeWash(await washRequest('/get_machine_status_v1',{uln:location.uln}));
  console.log(JSON.stringify({siteCode,location,machines},null,2));
} catch(e) { console.error(e.message); process.exitCode=1; }
