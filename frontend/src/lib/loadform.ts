// The "What's in this load?" form: what a student picks, and how it becomes the clothes-tips
// request. The API takes at most 8 tags of up to 40 characters plus 300 characters of text
// (infra/features/src/tips.mjs), so the answers become short tags and any overflow goes into the text.
import type { Kind } from '../types';

export const CLOTHES = ['Jeans', 'T-shirts', 'Hoodies', 'Gym clothes', 'Towels', 'Sheets', 'Sweaters', 'Delicates', 'Underwear & socks'] as const;
export const SWEATER = ['Wool or cashmere', 'Cotton or acrylic', 'Not sure'] as const;
export const DELICATE = ['Hand wash', 'Machine-wash gentle', 'Not sure'] as const;
export const COLORS = ['Darks', 'Lights & whites', 'Mixed', 'Brights'] as const;
export const SIZES = ['Small', 'Medium', 'Full'] as const;
/** Care-label answers that matter on each machine; the dryer shows them first. */
export const CARE: Record<Kind, readonly string[]> = {
  washer: ['Hand wash only', 'Dry clean only', 'Do not tumble dry'],
  dryer: ['Do not tumble dry', 'Lay flat to dry', 'Line dry'],
};

export interface LoadForm {
  clothes: string[];
  sweater?: string;
  delicate?: string;
  color?: string;
  bleed: boolean;
  size?: string;
  care: string[];
  text: string;
  avoid: boolean;
}
export const emptyForm = (): LoadForm => ({ clothes: [], bleed: false, care: [], text: '', avoid: true });

export const MAX_TAGS = 8, MAX_TAG = 40, MAX_TEXT = 300, MAX_NOTE = 140;

/** True when there's something to ask about. */
export const canAsk = (f: LoadForm) => f.clothes.length > 0 || f.text.trim().length > 0;

/** Only the answers that apply to this machine (a washer's colors don't matter in a dryer). */
export function forMachine(f: LoadForm, kind: Kind): LoadForm {
  return {
    ...f,
    sweater: f.clothes.includes('Sweaters') ? f.sweater : undefined,
    delicate: f.clothes.includes('Delicates') ? f.delicate : undefined,
    color: kind === 'washer' ? f.color : undefined,
    bleed: kind === 'washer' && f.bleed,
    care: f.care.filter(c => CARE[kind].includes(c)),
  };
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
function clothesTag(c: string, f: LoadForm) {
  if (c === 'Sweaters' && f.sweater && f.sweater !== 'Not sure') return `Sweaters (${lower(f.sweater)})`;
  if (c === 'Delicates' && f.delicate && f.delicate !== 'Not sure') return `Delicates (${lower(f.delicate)})`;
  return c;
}

/** Tags in order of importance: care labels (safety), then clothes, colors, new clothes, load size. */
export function tagsFor(f: LoadForm, kind: Kind): string[] {
  const g = forMachine(f, kind);
  return [
    ...g.care.map(c => `Label: ${lower(c)}`),
    ...g.clothes.map(c => clothesTag(c, g)),
    ...(g.color ? [`Colors: ${lower(g.color)}`] : []),
    ...(g.bleed ? ['New clothes that may bleed dye'] : []),
    ...(g.size ? [`Load: ${lower(g.size)}`] : []),
  ].map(t => t.slice(0, MAX_TAG));
}

/** The clothes-tips request: up to 8 tags, the rest added to the student's text. */
export function toRequest(f: LoadForm, kind: Kind): { chips: string[]; text: string } {
  const tags = tagsFor(f, kind), chips = tags.slice(0, MAX_TAGS), rest = tags.slice(MAX_TAGS);
  const note = f.text.trim().slice(0, MAX_NOTE);
  const text = [note, rest.length ? `Also: ${rest.join(', ')}.` : ''].filter(Boolean).join(' ').slice(0, MAX_TEXT);
  return { chips, text };
}

/** One line for "Same as last time": clothes, colors and load size. */
export function summary(f: LoadForm) {
  return [...f.clothes, f.color, f.size ? `${f.size} load` : ''].filter(Boolean).join(' · ');
}
