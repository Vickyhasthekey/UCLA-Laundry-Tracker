import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type MachineType, type OutcomeResult, type Setting } from '../api';
import { invalidate } from '../lib/hooks';
import { DRYER_RESULTS, WASHER_RESULTS, settingLong } from '../lib/labels';
import { Scale } from './Scale';
import { useToast } from './ui';

// How dry? (dryers) / How did it wash? (washers). Used as the machine page's
// bottom bar and inside the "done" sheet. Sends POST /machines/{id}/outcomes.
export function RateLoad({
  machineId,
  type,
  setting,
  extraMin,
  loadId,
  onDone,
  compact,
}: {
  machineId: string;
  type: MachineType;
  setting: Setting;
  extraMin: number | null;
  loadId: string | null;
  onDone?: () => void;
  compact?: boolean;
}) {
  const toast = useToast();
  const [value, setValue] = useState<OutcomeResult | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const options = (type === 'dryer' ? DRYER_RESULTS : WASHER_RESULTS) as { value: OutcomeResult; label: string }[];
  const title = type === 'dryer' ? 'How dry?' : 'How did it wash?';

  const send = async (v: OutcomeResult) => {
    setValue(v);
    setBusy(true);
    try {
      await api.outcome(machineId, { loadId, setting, extraMin, result: v });
      setSent(true);
      invalidate();
      toast(`Thanks! Counted for ${settingLong(setting)}.`);
      onDone?.();
    } catch (e) {
      toast(`Couldn't send that: ${(e as Error).message}`);
      setValue(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`rate${compact ? ' rate--compact' : ''}`}>
      <div className="rate__head">
        <strong>{title}</strong>
        <span>{sent ? `${settingLong(setting)} · thanks!` : 'Tap or slide'}</span>
      </div>
      <Scale options={options} value={value} onChange={send} label={title} disabled={busy || sent} />
      {sent && (
        <Link className="rate__more" to={`/m/${machineId}/report`}>
          Something else went wrong?
        </Link>
      )}
    </div>
  );
}
