import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api, type LoadProfile, type MachineSummary, type MachineType, type RoomDetail } from '../api';
import { FloorMap } from '../components/FloorMap';
import { Icon } from '../components/Icon';
import { MachineTile } from '../components/MachineTile';
import { Chips, ErrorNote, ExternalLink, Loading, Sheet, Toggle, useToast } from '../components/ui';
import { getPrefs, setPrefs } from '../lib/device';
import { invalidate, useAsync, useNow, usePrefs } from '../lib/hooks';
import { WASH_REPAIR_URL, describeLoad, machineName } from '../lib/labels';
import { agoLong } from '../lib/time';

export function HomeRoom() {
  const prefs = usePrefs();
  // No home room yet ("Skip for now"): show the first room the server has.
  const { data: rooms, error, reload } = useAsync(() => (prefs.homeRoomId ? Promise.resolve(undefined) : api.rooms()), [prefs.homeRoomId]);
  if (!prefs.onboarded) return <Navigate to="/welcome" replace />;
  const roomId = prefs.homeRoomId ?? rooms?.[0]?.id;
  if (roomId) return <Room roomId={roomId} />;
  if (rooms) return <ErrorNote error={new Error('There are no laundry rooms on the server yet.')} onRetry={reload} />;
  return error ? <ErrorNote error={error} onRetry={reload} /> : <Loading label="Loading the room" />;
}

export function OtherRoom() {
  const { roomId = '' } = useParams();
  const prefs = usePrefs();
  if (roomId === prefs.homeRoomId) return <Navigate to="/" replace />;
  return <Room roomId={roomId} />;
}

function Room({ roomId }: { roomId: string }) {
  const prefs = usePrefs();
  const navigate = useNavigate();
  const toast = useToast();
  const now = useNow(15_000);
  // GET /rooms/{roomId}, refreshed every ~30s as the doc says.
  const { data: room, error, reload } = useAsync(() => api.room(roomId), [roomId], 30_000);
  const [type, setType] = useState<MachineType>('washer');
  const [view, setView] = useState<'grid' | 'map'>('grid');
  const [switching, setSwitching] = useState(false);
  const [tuning, setTuning] = useState(false);
  const isHome = prefs.homeRoomId === roomId;

  // A home room saved against another backend (e.g. the fake data) may not exist here.
  const staleHome = isHome && !room && error instanceof ApiError && error.status === 404;
  useEffect(() => {
    if (staleHome) setPrefs({ homeRoomId: null });
  }, [staleHome]);

  if (error && !room) return <ErrorNote error={error} onRetry={reload} />;
  if (!room) return <Loading label="Loading the room" />;

  const counts = type === 'washer' ? room.washers : room.dryers;
  const list = room.machines.filter((m) => m.type === type);
  const quick = room.machines.find((m) => m.status === 'unconfirmed' && !prefs.answered.includes(m.id));

  const setHome = async () => {
    setPrefs({ homeRoomId: roomId, onboarded: true });
    await api.saveDevice({ homeRoomId: roomId, notifications: getPrefs().notifications }).catch(() => {});
    toast(`${room.name} is your home room.`);
    navigate('/', { replace: true });
  };

  return (
    <div className="screen">
      <header className="room-head">
        <div>
          <div className="eyebrow">{isHome ? 'Home room' : 'Laundry room'}</div>
          <button className="room-title" onClick={() => setSwitching(true)} aria-haspopup="dialog">
            <h1>{room.name}</h1>
            <span className="room-title__chev">
              <Icon name="down" size={16} />
            </span>
          </button>
        </div>
        {room.hasMap && (
          <div className="viewtoggle" role="tablist" aria-label="View">
            <button role="tab" aria-selected={view === 'grid'} className={view === 'grid' ? 'on' : ''} onClick={() => setView('grid')} aria-label="Grid">
              <Icon name="grid" />
            </button>
            <button role="tab" aria-selected={view === 'map'} className={view === 'map' ? 'on' : ''} onClick={() => setView('map')} aria-label="Map">
              <Icon name="map" />
            </button>
          </div>
        )}
      </header>

      {!isHome && (
        <button className="btn btn-secondary btn-block" onClick={setHome}>
          <Icon name="home" size={18} /> Set as home
        </button>
      )}

      <LoadCard load={prefs.load} onTune={() => setTuning(true)} roomId={roomId} />

      {quick && <QuickCheck machine={quick} />}

      <section className="card machines" aria-label="Machines">
        {view === 'grid' ? (
          <>
            <div className="typeswitch" role="tablist" aria-label="Machine type">
              {(['washer', 'dryer'] as const).map((t) => {
                const c = t === 'washer' ? room.washers : room.dryers;
                return (
                  <button key={t} role="tab" aria-selected={type === t} className={type === t ? 'on' : ''} onClick={() => setType(t)}>
                    {t === 'washer' ? 'Washers' : 'Dryers'} <span className="free">{c.free} free</span>
                  </button>
                );
              })}
            </div>
            <p className="meta">
              {counts.working} of {counts.total} working
            </p>
            <div className="tiles">
              {list.map((m) => (
                <MachineTile key={m.id} m={m} now={now} />
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="mapcounts">
              <span>
                Washers <b>{room.washers.free} free</b>
              </span>
              <span>
                Dryers <b>{room.dryers.free} free</b>
              </span>
            </div>
            <FloorMap machines={room.machines} onOpen={(m) => navigate(`/m/${m.id}`)} now={now} />
            <MapKey />
          </>
        )}
      </section>

      <ExternalLink href={WASH_REPAIR_URL}>Report a broken machine to WASH</ExternalLink>

      <SwitchRoomSheet open={switching} onClose={() => setSwitching(false)} current={room} />
      <LoadSheet open={tuning} onClose={() => setTuning(false)} roomId={roomId} />
    </div>
  );
}

function MapKey() {
  return (
    <div className="mapkey" aria-hidden="true">
      <span>
        <i className="ftile ftile--free" /> Free
      </span>
      <span>
        <i className="ftile ftile--inuse" /> In use
      </span>
      <span>
        <i className="ftile ftile--caution" /> Check status
      </span>
      <span>
        <i className="ftile ftile--out_of_order" /> Out of order
      </span>
    </div>
  );
}

function LoadCard({ load, onTune, roomId }: { load: LoadProfile | null; onTune: () => void; roomId: string }) {
  return (
    <section className="loadcard">
      <span className="loadcard__icon">
        <Icon name="thermo" size={22} />
      </span>
      {load ? (
        <button className="loadcard__text loadcard__text--btn" onClick={onTune} aria-label={`Your load: ${describeLoad(load)}. Edit`}>
          <strong>Your load</strong>
          <span>
            {describeLoad(load)} · <u>Edit</u>
          </span>
        </button>
      ) : (
        <div className="loadcard__text">
          <strong>Your load</strong>
          <span>Not set yet</span>
        </div>
      )}
      {load ? (
        <Link className="btn btn-light btn-sm" to={`/picks?room=${roomId}`}>
          Best machines
        </Link>
      ) : (
        <button className="btn btn-light btn-sm" onClick={onTune}>
          Tune
        </button>
      )}
    </section>
  );
}

function QuickCheck({ machine }: { machine: MachineSummary }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { data } = useAsync(() => api.machine(machine.id), [machine.id]);
  const answer = async (kind: 'still_broken' | 'works_now') => {
    setBusy(true);
    try {
      const res = await api.confirm(machine.id, { kind, reportId: data?.openReportId ?? null });
      setPrefs((p) => ({ answered: [...p.answered, machine.id] }));
      invalidate();
      toast(kind === 'works_now' ? (res.status === 'working' ? `Thanks! ${machineName(machine)} is back to Working.` : 'Thanks! One more "works now" clears it.') : 'Thanks! We kept the warning up.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card quick" aria-label="Quick check">
      <button className="quick__x" aria-label="Not now" onClick={() => setPrefs((p) => ({ answered: [...p.answered, machine.id] }))}>
        <Icon name="x" size={16} />
      </button>
      <strong>Is {machineName(machine)} still broken?</strong>
      <span className="meta">
        {machine.openReports} report{machine.openReports === 1 ? '' : 's'}
        {data?.lastReportAt ? ` · ${agoLong(data.lastReportAt)}` : ''} · nobody confirmed
      </span>
      <div className="row2">
        <button className="btn btn-secondary" disabled={busy} onClick={() => answer('still_broken')}>
          Still broken
        </button>
        <button className="btn btn-primary" disabled={busy} onClick={() => answer('works_now')}>
          Works now
        </button>
      </div>
    </section>
  );
}

function SwitchRoomSheet({ open, onClose, current }: { open: boolean; onClose: () => void; current: RoomDetail }) {
  const navigate = useNavigate();
  const prefs = usePrefs();
  const { data: rooms } = useAsync(() => (open ? api.rooms() : Promise.resolve(undefined)), [open]);
  const go = (id: string) => {
    onClose();
    navigate(id === prefs.homeRoomId ? '/' : `/rooms/${id}`);
  };
  return (
    <Sheet open={open} onClose={onClose} title="Switch room">
      {!rooms ? (
        <Loading />
      ) : (
        <ul className="list">
          {[...rooms]
            .sort((a, b) => (a.id === prefs.homeRoomId ? -1 : b.id === prefs.homeRoomId ? 1 : 0))
            .map((r) => (
              <li key={r.id}>
                <button className={`list__row${r.id === current.id ? ' on' : ''}`} onClick={() => go(r.id)}>
                  <span>
                    <strong>{r.name}</strong>
                    {r.id === prefs.homeRoomId && <span className="tag">Home</span>}
                  </span>
                  <span className="meta">
                    {r.washers.free} washers · {r.dryers.free} dryers free
                  </span>
                </button>
              </li>
            ))}
        </ul>
      )}
    </Sheet>
  );
}

const DEFAULT_LOAD: LoadProfile = { need: 'wash_dry', thickness: 'mixed', fabric: 'cotton', size: 'half', colors: 'mixed', avoidShrink: false };

export function LoadSheet({ open, onClose, roomId }: { open: boolean; onClose: () => void; roomId: string }) {
  const navigate = useNavigate();
  const prefs = usePrefs();
  const [draft, setDraft] = useState<LoadProfile>(prefs.load ?? DEFAULT_LOAD);
  const set = <K extends keyof LoadProfile>(k: K, v: LoadProfile[K]) => setDraft((d) => ({ ...d, [k]: v }));
  return (
    <Sheet open={open} onClose={onClose} title="What's in your load?">
      <div className="form">
        <button className="chip chip--ghost" onClick={() => prefs.load && setDraft(prefs.load)} disabled={!prefs.load}>
          Same as last time
        </button>
        <label className="form__label">Need</label>
        <Chips label="Need" value={draft.need} onChange={(v) => set('need', v)} options={[{ value: 'wash', label: 'Wash' }, { value: 'dry', label: 'Dry' }, { value: 'wash_dry', label: 'Wash + dry' }]} />
        <label className="form__label">Thickness</label>
        <Chips label="Thickness" value={draft.thickness} onChange={(v) => set('thickness', v)} options={[{ value: 'thin', label: 'Thin' }, { value: 'mixed', label: 'Mixed' }, { value: 'thick', label: 'Thick' }]} />
        <label className="form__label">Fabric</label>
        <Chips label="Fabric" value={draft.fabric} onChange={(v) => set('fabric', v)} options={[{ value: 'cotton', label: 'Cotton' }, { value: 'synthetic', label: 'Synthetic' }, { value: 'mixed', label: 'Mixed' }, { value: 'delicate', label: 'Delicate' }]} />
        <label className="form__label">How full</label>
        <Chips label="How full" value={draft.size} onChange={(v) => set('size', v)} options={[{ value: 'small', label: 'Small' }, { value: 'half', label: 'Half' }, { value: 'full', label: 'Full' }]} />
        <label className="form__label">Colors</label>
        <Chips label="Colors" value={draft.colors} onChange={(v) => set('colors', v)} options={[{ value: 'darks', label: 'Darks' }, { value: 'lights', label: 'Lights' }, { value: 'mixed', label: 'Mixed' }]} />
        <div className="option-row">
          <span>Avoid shrinking</span>
          <Toggle label="Avoid shrinking" on={draft.avoidShrink} onChange={(v) => set('avoidShrink', v)} />
        </div>
        <button
          className="btn btn-primary btn-block"
          onClick={() => {
            setPrefs({ load: draft });
            onClose();
            navigate(`/picks?room=${roomId}`);
          }}
        >
          Show best machines
        </button>
        {prefs.load && (
          <button
            className="btn btn-ghost btn-block"
            onClick={() => {
              setPrefs({ load: null });
              onClose();
            }}
          >
            Clear my load
          </button>
        )}
      </div>
    </Sheet>
  );
}
