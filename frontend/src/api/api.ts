import type {
  ClothesTips,
  DeviceSettings,
  Load,
  LoadProfile,
  LoadsResponse,
  MachineDetail,
  OutcomeResult,
  Recommendations,
  ReportReason,
  RoomDetail,
  RoomSummary,
  Setting,
} from './types';

/** One method per endpoint in the handoff doc's API table. */
export interface Api {
  /** GET /rooms */
  rooms(): Promise<RoomSummary[]>;
  /** GET /rooms/{roomId} */
  room(roomId: string): Promise<RoomDetail>;
  /** GET /machines/{machineId} */
  machine(machineId: string): Promise<MachineDetail>;
  /** POST /machines/{machineId}/reports */
  report(machineId: string, body: { reason: ReportReason; setting: Setting | null; extraMin: number | null; details: string | null }): Promise<{ reportId: string }>;
  /** POST /machines/{machineId}/confirmations */
  confirm(machineId: string, body: { kind: 'same_here' | 'still_broken' | 'works_now'; reportId: string | null }): Promise<{ status: MachineDetail['status'] }>;
  /** POST /machines/{machineId}/outcomes */
  outcome(machineId: string, body: { loadId: string | null; setting: Setting; extraMin: number | null; result: OutcomeResult }): Promise<{ ok: true }>;
  /** POST /recommendations */
  recommendations(body: { roomId: string; load: LoadProfile }): Promise<Recommendations>;
  /** POST /clothes-tips */
  clothesTips(body: { machineId: string; text: string; chips: string[]; avoidShrinking: boolean }): Promise<ClothesTips>;
  /** POST /loads */
  startLoad(body: { machineId: string; setting: Setting; extraMin: number }): Promise<Load>;
  /** PATCH /loads/{loadId} */
  updateLoad(loadId: string, body: { addMin: number } | { cancel: true }): Promise<Load>;
  /** GET /loads?deviceId= */
  loads(): Promise<LoadsResponse>;
  /** PUT /devices/{deviceId} */
  saveDevice(body: DeviceSettings): Promise<{ ok: true }>;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
