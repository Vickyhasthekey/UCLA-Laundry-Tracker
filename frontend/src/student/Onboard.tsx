import { useState } from 'react';
import { Btn, I } from '../components/ui';
import { allRooms } from '../lib/machines';
import * as A from '../lib/actions';
import { Screen, RoomRow } from './Screen';

export function Onboard() {
  const rooms = allRooms();
  // Until the student picks, preselect the first room (API rooms arrive a moment after launch).
  const [picked, setSel] = useState<string | null>(null);
  const sel = picked ?? rooms[0]?.id ?? 'hedrick';
  const [q, setQ] = useState('');
  const list = rooms.filter(r => r.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Screen dark pb={170} overlay={
      <div className="bottom-fixed">
        <Btn kind="yellow" full onClick={() => A.setHome(sel)}>Set as home room</Btn>
        <button type="button" className="link light" onClick={A.skipOnboarding}>Skip for now</button>
      </div>}>
      <h1 className="title48 light">Choose your<br />home room</h1>
      <label className="search">{I('search', 20)}<input value={q} onChange={e => setQ(e.target.value)} placeholder="Search halls" aria-label="Search halls" /></label>
      <div className="px stack8">
        {list.map(r => <RoomRow key={r.id} r={r} dark hideSub sel={sel === r.id} onClick={() => setSel(r.id)} />)}
        {!list.length ? <div className="empty dark">No hall matches “{q}”.</div> : null}
      </div>
    </Screen>
  );
}
