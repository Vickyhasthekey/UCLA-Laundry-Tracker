import { Link } from 'react-router-dom';
import type { MachineSummary } from '../api/types';
import { machineName, tileState } from '../lib/labels';
import { MachineIcon } from './MachineIcon';

export function MachineTile({ m, now }: { m: MachineSummary; now: number }) {
  const st = tileState(m, now);
  return (
    <Link to={`/m/${m.id}`} className={`tile tile--${st.key}`} aria-label={`${machineName(m)}, ${st.label}`}>
      <MachineIcon type={m.type} number={m.number} state={st.key} size={30} />
      <span className="tile__text">
        <span className="tile__name">{machineName(m)}</span>
        <span className="tile__state">{st.label}</span>
      </span>
    </Link>
  );
}
