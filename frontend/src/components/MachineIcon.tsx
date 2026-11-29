import type { MachineType } from '../api/types';

// The little washer / dryer drawn on tiles, the machine page header and loads.
// `state` is a tile state key: free, inuse, caution, unconfirmed, under_review, out_of_order.

const RING: Record<string, string> = {
  free: 'var(--green)',
  inuse: 'var(--grey)',
  caution: 'var(--yellow)',
  unconfirmed: 'var(--yellow)',
  under_review: 'var(--yellow)',
  out_of_order: 'var(--red)',
};

const BADGE: Record<string, { bg: string; glyph: string } | undefined> = {
  caution: { bg: 'var(--yellow)', glyph: '!' },
  unconfirmed: { bg: 'var(--yellow)', glyph: '?' },
  under_review: { bg: 'var(--yellow)', glyph: '…' },
  out_of_order: { bg: 'var(--red)', glyph: '×' },
};

export function MachineIcon({
  type,
  number,
  state,
  size = 36,
  showNumber = true,
}: {
  type: MachineType;
  number: number;
  state: string;
  size?: number;
  showNumber?: boolean;
}) {
  const ring = RING[state] ?? 'var(--grey)';
  const badge = BADGE[state];
  const spinning = state === 'inuse';
  return (
    <svg className={`micon${spinning ? ' micon--spin' : ''}`} width={size} height={size * 1.1} viewBox="0 0 40 44" role="img" aria-label={`${type} ${number}`}>
      <rect x="2" y="2" width="36" height="40" rx="7" fill="#fff" stroke="#c9d3df" strokeWidth="1.5" />
      <rect x="2" y="2" width="36" height="9" rx="6" fill="#eef2f7" />
      <circle cx="9" cy="6.5" r="1.4" fill="#b6c2d1" />
      <rect x="21" y="5" width="12" height="3" rx="1.5" fill={type === 'dryer' ? '#ffd27a' : '#9cc4ff'} />
      <circle cx="20" cy="26" r="11.5" fill={spinning ? '#dfe4ea' : '#f4f7fb'} stroke={ring} strokeWidth="2.4" strokeDasharray={state === 'unconfirmed' ? '3 2.4' : undefined} />
      {spinning && (
        <g className="micon__drum">
          <path d="M12.5 27c2.5-2.5 5 2.5 7.5 0s5 2.5 7.5 0" stroke="#9aa5b3" strokeWidth="2" fill="none" strokeLinecap="round" />
          <circle cx="15" cy="21" r="1.3" fill="#9aa5b3" />
          <circle cx="25.5" cy="31.5" r="1.3" fill="#9aa5b3" />
        </g>
      )}
      {showNumber && (
        <text x="20" y="29.6" textAnchor="middle" fontSize={number > 9 ? 9 : 10} fontWeight="700" fill="#16324f" fontFamily="var(--font)">
          {number}
        </text>
      )}
      {badge && (
        <g>
          <circle cx="35" cy="5" r="5" fill={badge.bg} stroke="#fff" strokeWidth="1.5" />
          <text x="35" y="8" textAnchor="middle" fontSize="8" fontWeight="800" fill={state === 'out_of_order' ? '#fff' : '#16324f'} fontFamily="var(--font)">
            {badge.glyph}
          </text>
        </g>
      )}
    </svg>
  );
}
