// Clothes tips for one machine. Machines from the API use POST /clothes-tips. Sample
// machines get a rule-based answer from the student reports, or ask Claude when the page
// runs inside claude.ai (window.claude is there). Any failure falls back to the rules.
import { EXTRAS, HEATS, HEAT_LABEL } from '../data/sample';
import { api } from './api';
import { bestRow, mName, rowFor, rowSub } from './machines';
import type { Heat, Machine, Setting } from '../types';

export interface Tips { ai: boolean; set: Setting; why: string; faster: (Setting & { caveat: string }) | null; steps: string[]; hang: string | null; airDry?: boolean; left?: number | null; cached?: boolean }

interface Sampler { json?: (p: string, o: object) => Promise<unknown>; (p: string, o: object): Promise<{ text: string }> }
declare global { interface Window { claude?: { use: (name: string) => Sampler | Promise<Sampler> } } }

let samplerP: Promise<Sampler | null> | null = null;
function sampler() {
  if (!samplerP) samplerP = window.claude && typeof window.claude.use === 'function' ? Promise.resolve(window.claude.use('sample')).catch(() => null) : Promise.resolve(null);
  return samplerP;
}

/** Tags that describe the load rather than a piece of clothing (from lib/loadform). */
const META = /^(label|load|colors):|^new clothes/i;

export function ruleTips(m: Machine, clothes: string[], text: string, avoid: boolean): Tips {
  const tags = clothes.map(c => c.toLowerCase()), t = (text || '').toLowerCase();
  const has = (word: string) => { const k = word.toLowerCase().replace(/s$/, ''); return tags.some(x => x.includes(k)) || t.includes(k); };
  const items = clothes.filter(c => !META.test(c));
  const wool = has('wool') || has('cashmere'), dark = has('dark'), light = has('lights & white') || has('white');
  const bleed = has('bleed'), full = has('load: full'), small = has('load: small');
  // Care labels decide first: some loads shouldn't go in this machine at all.
  const skip = (why: string, steps: string[], hang: string | null): Tips => ({ ai: false, set: { heat: m.kind === 'dryer' ? 'none' : 'delicate', extra: 0 }, why, faster: null, steps, hang, airDry: true });
  if (m.kind === 'dryer' && (has('do not tumble dry') || has('lay flat to dry') || has('line dry')))
    return skip('The care label says not to tumble dry, so skip the dryer for this load.', ['Gently squeeze out extra water; don’t wring.', has('line dry') ? 'Hang the clothes on a line or rack.' : 'Reshape the clothes and lay them flat on a towel.'], has('line dry') ? 'Line dry everything in this load.' : 'Lay flat to dry. Don’t hang knits.');
  if (m.kind === 'dryer' && wool && items.length === 1)
    return skip('Wool shouldn’t go in the dryer, even on low heat.', ['Gently reshape the sweaters.', 'Lay them flat on a clean towel to dry.'], 'Lay wool flat to dry. Don’t hang or tumble it.');
  if (m.kind === 'washer' && has('dry clean only'))
    return skip('Dry-clean-only clothes shouldn’t go in this washer.', ['Take the dry-clean-only items to a cleaner.', 'Wash the rest of the load separately.'], null);
  if (m.kind === 'washer' && has('hand wash only'))
    return skip('The care label says hand wash, so skip the machine for this load.', ['Use cool water and a little gentle detergent.', 'Squeeze gently; don’t wring.'], 'Lay flat or hang to dry, as the label says.');

  const best = bestRow(m); let set: Setting, why: string;
  if (m.kind === 'dryer') {
    let heat: Heat = best.heat;
    if ((avoid || has('Sweaters') || has('Hoodies')) && heat === 'high') heat = 'medium';
    if (has('Delicates') || wool) heat = 'low';
    const r = rowFor(m, heat); let extra = r && r.d ? r.extra : 0;
    if ((has('Jeans') || has('Towels') || has('Sheets') || full) && extra < 9) extra = 9;
    if (small) extra = 0;
    set = { heat, extra };
    why = `${HEAT_LABEL[heat]} ${avoid || has('Hoodies') ? 'keeps things from shrinking' : 'works best on this dryer'}.${extra ? ` The extra ${extra} min gets ${has('Jeans') ? 'the jeans' : has('Towels') ? 'the towels' : full ? 'a full load' : 'thick things'} dry.` : ''}`;
  } else {
    let heat: Heat = has('Delicates') || wool ? 'delicate' : (dark || bleed || has('Jeans')) ? 'cold' : (light || has('Towels') || has('Sheets')) ? 'warm' : best.heat;
    if (avoid && heat === 'hot') heat = 'warm';
    set = { heat, extra: has('Gym clothes') ? 1 : 0 };
    why = `${HEAT_LABEL[heat]} wash ${heat === 'cold' ? (bleed ? 'keeps new dye from running' : 'keeps dark colors from fading') : heat === 'delicate' ? 'is gentle on delicates' : 'handles everyday loads well'}.${set.extra ? ' An extra rinse clears detergent out of gym clothes.' : ''}`;
  }
  const fh: Heat = m.kind === 'dryer' ? 'high' : 'hot';
  const faster = set.heat !== fh && !wool && !has('Delicates') ? { heat: fh, extra: 0, caveat: m.kind === 'dryer' ? (has('Hoodies') || avoid ? 'may shrink hoodies' : 'harder on fabric') : 'can fade colors' } : null;
  const TIP: Record<string, string> = { Jeans: 'Turn jeans inside out so they fade less.', 'T-shirts': 'Turn printed T-shirts inside out.', Hoodies: 'Zip the hoodies and empty the pockets.', 'Gym clothes': m.kind === 'dryer' ? 'Skip dryer sheets with gym clothes. They trap smell.' : 'Wash gym clothes inside out to lift sweat.', Towels: 'Shake towels out first so they dry evenly.', Sheets: 'Dry sheets on their own so they don’t ball up.', Sweaters: 'Lay wool sweaters flat to dry instead.', Delicates: 'Put delicates in a mesh bag.', 'Underwear & socks': 'Put socks in a mesh bag so they don’t go missing.' };
  const steps = [
    ...(bleed ? ['Wash new clothes on their own the first time.'] : []),
    ...(dark && !bleed ? ['Turn darks inside out to keep the color.'] : []),
    ...items.map(c => TIP[c.replace(/ \(.*\)$/, '')]).filter(Boolean),
    ...(full && m.kind === 'dryer' ? ['Don’t overfill: leave room for the clothes to tumble.'] : []),
  ].filter((x, i, a) => a.indexOf(x) === i).slice(0, 3);
  const hang = has('Gym clothes') ? 'Leggings and sports bras. Heat wears out the stretch.' : wool ? 'Wool sweaters. Lay them flat to dry; heat shrinks wool fast.' : has('Sweaters') ? 'Sweaters. Lay them flat if they’re wool.' : null;
  return { ai: false, set, why, faster, steps, hang };
}

interface AiReply { heat?: string; extra?: number | string; why?: string; faster?: { heat?: string; extra?: number | string; caveat?: string } | null; steps?: unknown[]; hang?: string | null }

type TipsRequest = Parameters<typeof api.clothesTips>[0];
const inFlight = new Map<string, ReturnType<typeof api.clothesTips>>();
/** The same question asked again while the first is still running gets the same answer, so one
 *  tap never costs two AI requests (React runs effects twice in development). */
function askOnce(body: TipsRequest) {
  const key = JSON.stringify(body), running = inFlight.get(key);
  if (running) return running;
  const p = api.clothesTips(body).finally(() => inFlight.delete(key));
  inFlight.set(key, p); return p;
}

export async function tips(m: Machine, clothes: string[], text: string, avoid: boolean): Promise<Tips> {
  const rules = ruleTips(m, clothes, text, avoid);
  if (m.live) {
    const t = await askOnce({ machineId: m.id, text, chips: clothes, avoidShrinking: avoid });
    return { ai: true, set: { heat: t.setting, extra: t.extraMin || 0 }, why: t.why, faster: null, steps: t.beforeYouStart.slice(0, 3), hang: t.hangToDry, airDry: t.airDry, left: t.remainingToday ?? null, cached: !!t.cached };

  }
  try {
    const s = await sampler(); if (!s) return rules;
    const heats = HEATS[m.kind].map(h => h[0] as string), extras = EXTRAS[m.kind].map(e => e[0]);
    const stats = m.rows.map(r => `${HEAT_LABEL[r.heat]} (${rowSub(m.kind, r)}): worked ${r.n} of ${r.d}`).join('; ');
    const load = [...clothes, text].filter(Boolean).join(', ') || 'mixed clothes';
    const prompt = `You help UCLA students pick settings on a shared campus laundry machine.\nMachine: ${mName(m)}, a ${m.kind}.\nStudent reports on this machine: ${stats}.\nThis load: ${load}.${avoid ? ' The student wants to avoid shrinking.' : ''}\nReply with JSON only, in this shape: {"heat": one of ${JSON.stringify(heats)}, "extra": one of ${JSON.stringify(extras)} (${m.kind === 'dryer' ? 'extra minutes' : '1 means one extra rinse'}), "why": "one or two short plain sentences", "faster": {"heat": ..., "extra": ..., "caveat": "a few words"} or null, "steps": ["two or three short tips for this exact load"], "hang": "what to hang dry instead and why, one sentence" or null}. Prefer settings that worked often in the reports.`;
    const v = (typeof s.json === 'function' ? await s.json(prompt, { modelTier: 'quick' }) : JSON.parse((await s(prompt, { modelTier: 'quick' })).text)) as AiReply;
    if (!v || !v.heat || !heats.includes(v.heat) || !extras.includes(Number(v.extra))) return rules;
    const f = v.faster && v.faster.heat && heats.includes(v.faster.heat) && extras.includes(Number(v.faster.extra)) ? { heat: v.faster.heat as Heat, extra: Number(v.faster.extra), caveat: String(v.faster.caveat || '').slice(0, 40) } : null;
    return { ai: true, set: { heat: v.heat as Heat, extra: Number(v.extra) }, why: String(v.why || rules.why).slice(0, 260), faster: f, steps: (Array.isArray(v.steps) ? v.steps : []).map(x => String(x).slice(0, 120)).slice(0, 3), hang: v.hang ? String(v.hang).slice(0, 160) : null };
  } catch { return rules; }
}
