export type MachineType = "washer" | "dryer";

export type MachineStatus =
  | "works"
  | "caution"
  | "broken"
  | "unknown";

export type ReportOutcome =
  | "worked_fine"
  | "problem";

export interface Room {
  roomId: string;
  hall: string;
  name: string;
}

export interface Machine {
  code: string;
  roomId: string;
  label: string;
  type: MachineType;
  status: MachineStatus;
  reason: string;
  lastReportAt: string | null;
}

export interface PublicReport {
  id: string;
  machineCode: string;
  outcome: ReportOutcome;
  setting?: string;
  symptom?: string;
  createdAt: string;
}

export interface StoredReport extends PublicReport {
  deviceHash: string;
  undoneAt?: string;
}
