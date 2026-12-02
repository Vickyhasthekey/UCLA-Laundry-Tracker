// Clothes tips for one machine. Machines from the API use POST /clothes-tips. Sample
// machines get a rule-based answer from the student reports, or ask Claude when the page
// runs inside claude.ai (window.claude is there). Any failure falls back to the rules.
import { EXTRAS, HEATS, HEAT_LABEL } from '../data/sample';
import { api } from './api';
import { bestRow, mName, rowFor, rowSub } from './machines';
import type { Heat, Machine, Setting } from '../types';

export interface Tips { ai: boolean; set: Setting; why: string; faster: (Setting & { caveat: string }) | null; steps: string[]; hang: string | null }

interface Sampler { json?: (p: string, o: object) => Promise<unknown>; (p: string, o: object): Promise<{ text: string }> }
declare global { interface Window { claude?: { use: (name: string) => Sampler | Promise<Sampler> } } }

let samplerP: Promise<Sampler | null> | null = null;
function sampler() {
  if (!samplerP) samplerP = window.claude && typeof window.claude.use === 'function' ? Promise.resolve(window.claude.use('sample')).catch(() => null) : Promise.resolve(null);
  return samplerP;
}

export function ruleTips(m: Machine, clothes: string[], text: string, avoid: boolean): Tips {
  const t = (text || '').toLowerCase(), has = (c: string) => clothes.includes(c) || t.includes(c.toLowerCase().replace(/s$/, ''));
  const best = bestRow(m); let set: Setting, why: string;
  if (m.kind === 'dryer') {
    let heat: Heat = best.heat;
    if ((avoid || has('Sweaters') || has('Hoodies')) && heat === 'high') heat = 'medium';
    if (has('Delicates')) heat = 'low';
    const r = rowFor(m, heat); let extra = r && r.d ? r.extra : 0;
    if ((has('Jeans') || has('Towels') || has('Sheets')) && extra < 9) extra = 9;
    set = { heat, extra };
    why = `${HEAT_LABEL[heat]} ${avoid || has('Hoodies') ? 'keeps things from shrinking' : 'works best on this dryer'}.${extra ? ` The extra ${extra} min gets ${has('Jeans') ? 'the jeans' : has('Towels') ? 'the towels' : 'thick things'} dry.` : ''}`;
  } else {
    const heat: Heat = has('Delicates') ? 'delicate' : (has('Dark colors') || has('Jeans')) ? 'cold' : (has('Towels') || has('Sheets')) ? 'warm' : best.heat;
    set = { heat, extra: has('Gym clothes') ? 1 : 0 };
    why = `${HEAT_LABEL[heat]} wash ${heat === 'cold' ? 'keeps dark colors from fading' : heat === 'delicate' ? 'is gentle on delicates' : 'handles everyday loads well'}.${set.extra ? ' An extra rinse clears detergent out of gym clothes.' : ''}`;
  }
  const fh: Heat = m.kind === 'dryer' ? 'high' : 'hot';
  const faster = set.heat !== fh ? { heat: fh, extra: 0, caveat: m.kind === 'dryer' ? (has('Hoodies') || avoid ? 'may shrink hoodies' : 'harder on fabric') : 'can fade colors' } : null;
  const TIP: Record<string, string> = { Jeans: 'Turn jeans inside out so they fade less.', Hoodies: 'Zip the hoodies and empty the pockets.', 'Gym clothes': m.kind === 'dryer' ? 'Skip dryer sheets with gym clothes. They trap smell.' : 'Wash gym clothes inside out to lift sweat.', Towels: 'Shake towels out first so they dry evenly.', Sheets: 'Dry sheets on their own so they don’t ball up.', Sweaters: 'Lay wool sweaters flat to dry instead.', Delicates: 'Put delicates in a mesh bag.', 'Dark colors': 'Turn darks inside out to keep the color.' };
  return { ai: false, set, why, faster, steps: clothes.map(c => TIP[c]).filter(Boolean).slice(0, 3), hang: has('Gym clothes') ? 'Leggings and sports bras. Heat wears out the stretch.' : has('Sweaters') ? 'Wool sweaters. Heat shrinks wool fast.' : null };
}

interface AiReply { heat?: string; extra?: number | string; why?: string; faster?: { heat?: string; extra?: number | string; caveat?: string } | null; steps?: unknown[]; hang?: string | null }

export async function tips(m: Machine, clothes: string[], text: string, avoid: boolean): Promise<Tips> {
  const rules = ruleTips(m, clothes, text, avoid);
  if (m.live) {
    try {
      const t = await api.clothesTips({ machineId: m.id, text, chips: clothes, avoidShrinking: avoid });
      return { ai: true, set: { heat: t.setting, extra: t.extraMin || 0 }, why: t.why, faster: t.faster ? { heat: t.faster.setting, extra: t.faster.extraMin || 0, caveat: t.faster.note } : null, steps: t.beforeYouStart.slice(0, 3), hang: t.hangToDry };
    } catch { return rules; }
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
