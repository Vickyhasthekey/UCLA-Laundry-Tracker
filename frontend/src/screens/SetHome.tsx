import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEFAULT_ROOM_ID, api } from '../api';
import { Icon } from '../components/Icon';
import { ErrorNote, Loading } from '../components/ui';
import { getPrefs, setPrefs } from '../lib/device';
import { useAsync } from '../lib/hooks';

// Screen 1 · Set your home room → PUT /devices/{deviceId}
export function SetHomeScreen() {
  const navigate = useNavigate();
  const { data: rooms, error, reload } = useAsync(() => api.rooms(), []);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<string | null>(null);

  const save = async () => {
    if (!pick) return;
    setPrefs({ homeRoomId: pick, onboarded: true });
    await api.saveDevice({ homeRoomId: pick, notifications: getPrefs().notifications }).catch(() => {});
    navigate('/', { replace: true });
  };

  return (
    <div className="screen screen--welcome">
      <h1 className="screen-title">Choose your home room</h1>
      <p className="onsky-meta">Saved on this device. No sign-in.</p>
      <label className="search">
        <Icon name="search" size={18} />
        <span className="sr-only">Search halls</span>
        <input placeholder="Search halls" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {error && !rooms && <ErrorNote error={error} onRetry={reload} />}
      {!rooms && !error && <Loading />}
      {rooms && (
        <ul className="list card" role="radiogroup" aria-label="Laundry rooms">
          {rooms
            .filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()))
            .map((r) => (
              <li key={r.id}>
                <button role="radio" aria-checked={pick === r.id} className={`list__row${pick === r.id ? ' on' : ''}`} onClick={() => setPick(r.id)}>
                  <strong>{r.name}</strong>
                  <span className="meta">
                    {r.washers.working}/{r.washers.total} washers · {r.dryers.working}/{r.dryers.total} dryers
                  </span>
                </button>
              </li>
            ))}
        </ul>
      )}
      <button className="btn btn-primary btn-block" disabled={!pick} onClick={save}>
        Set as home room
      </button>
      <button
        className="btn btn-ghost btn-block"
        onClick={() => {
          setPrefs({ onboarded: true });
          navigate(`/rooms/${DEFAULT_ROOM_ID}`, { replace: true });
        }}
      >
        Skip for now
      </button>
    </div>
  );
}
