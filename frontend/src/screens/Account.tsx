import { useState } from 'react';
import { api, demoTools, usingMock } from '../api';
import { Sheet, Toggle, ExternalLink, Loading, Segmented, useToast } from '../components/ui';
import { getDeviceId, resetDevice, setPrefs, type SkyChoice } from '../lib/device';
import { invalidate, useAsync, usePrefs } from '../lib/hooks';
import { WASH_REFUND_URL, WASH_REPAIR_URL } from '../lib/labels';

// Screen 12 · Account → PUT /devices/{deviceId}. No sign-in: it's all this device.
export function AccountScreen() {
  const prefs = usePrefs();
  const toast = useToast();
  const { data: rooms } = useAsync(() => api.rooms(), []);
  const [changing, setChanging] = useState(false);
  const home = rooms?.find((r) => r.id === prefs.homeRoomId);

  const save = (patch: Parameters<typeof setPrefs>[0]) => {
    const next = setPrefs(patch);
    api.saveDevice({ homeRoomId: next.homeRoomId, notifications: next.notifications }).catch(() => toast("Couldn't save to the server. Saved on this phone."));
  };

  const setNotify = async (key: 'cycleDone' | 'reportedFixed', on: boolean) => {
    if (on && 'Notification' in window && Notification.permission === 'default') {
      await Notification.requestPermission().catch(() => 'denied');
    }
    save((p) => ({ notifications: { ...p.notifications, [key]: on } }));
  };

  return (
    <div className="screen">
      <h1 className="screen-title">Account</h1>
      <p className="onsky-meta">No sign-in · saved on this device</p>

      <section className="card">
        <h2 className="card__title">Home laundry room</h2>
        {!rooms ? (
          <Loading />
        ) : (
          <div className="option-row">
            <span>
              <strong>{home?.name ?? 'Not set'}</strong>
              {home && (
                <span className="meta block">
                  {home.washers.working}/{home.washers.total} washers · {home.dryers.working}/{home.dryers.total} dryers working
                </span>
              )}
            </span>
            <button className="btn btn-light btn-sm" onClick={() => setChanging(true)}>
              Change
            </button>
          </div>
        )}
      </section>

      <section className="card">
        <h2 className="card__title">Notifications</h2>
        <div className="option-row">
          <span>Cycle done</span>
          <Toggle label="Notify when my cycle is done" on={prefs.notifications.cycleDone} onChange={(v) => setNotify('cycleDone', v)} />
        </div>
        <div className="option-row">
          <span>Reported machine fixed</span>
          <Toggle label="Notify when a machine I reported is fixed" on={prefs.notifications.reportedFixed} onChange={(v) => setNotify('reportedFixed', v)} />
        </div>
        <p className="meta small">On the web, alerts only show while the site is open. The phone app gets real push alerts.</p>
      </section>

      <section className="card">
        <h2 className="card__title">Sky</h2>
        <Segmented<SkyChoice>
          label="Sky"
          className="seg--sm seg--wrap"
          value={prefs.sky}
          onChange={(v) => setPrefs({ sky: v })}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'morning', label: 'Morning' },
            { value: 'day', label: 'Day' },
            { value: 'sunset', label: 'Sunset' },
            { value: 'night', label: 'Night' },
          ]}
        />
        <p className="meta small">Auto follows the time of day.</p>
      </section>

      <section className="card links">
        <h2 className="card__title">Help</h2>
        <ExternalLink href={WASH_REFUND_URL}>Get your money back from WASH</ExternalLink>
        <ExternalLink href={WASH_REPAIR_URL}>Report a broken machine to WASH</ExternalLink>
      </section>

      <p className="onsky-meta small center">Device {getDeviceId().slice(0, 8)}</p>
      {demoTools && (
        <button
          className="demo-link"
          onClick={() => {
            demoTools?.reset();
            resetDevice();
            invalidate();
            toast('Demo data reset.');
          }}
        >
          {usingMock ? 'Demo: reset fake data and this device' : 'Demo: reset timers and this device'}
        </button>
      )}

      <Sheet open={changing} onClose={() => setChanging(false)} title="Home laundry room">
        <ul className="list">
          {rooms?.map((r) => (
            <li key={r.id}>
              <button
                className={`list__row${r.id === prefs.homeRoomId ? ' on' : ''}`}
                onClick={() => {
                  save({ homeRoomId: r.id, onboarded: true });
                  setChanging(false);
                  toast(`${r.name} is your home room.`);
                }}
              >
                <strong>{r.name}</strong>
                <span className="meta">
                  {r.washers.working}/{r.washers.total} · {r.dryers.working}/{r.dryers.total}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </div>
  );
}
