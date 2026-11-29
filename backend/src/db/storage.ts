import type {
  Room,
  Machine,
  StoredReport,
} from "../types";

export interface Storage {
  listRooms(): Promise<Room[]>;

  getRoom(
    roomId: string
  ): Promise<Room | undefined>;

  listMachines(
    roomId: string
  ): Promise<Machine[]>;

  getMachine(
    code: string
  ): Promise<Machine | undefined>;

  listReports(
    machineCode: string
  ): Promise<StoredReport[]>;

  getReport(
    id: string
  ): Promise<StoredReport | undefined>;

  createReportWithRateLimit?(
    report: StoredReport,
    ip: string,
    secret: string
  ): Promise<void>;

  createReport(
    report: StoredReport
  ): Promise<void>;

  undoReport(
    report: StoredReport,
    undoneAt: string
  ): Promise<void>;

  refreshMachineStatus?(
    code: string
  ): Promise<Machine>;

  saveMachine(
    machine: Machine
  ): Promise<void>;
}
