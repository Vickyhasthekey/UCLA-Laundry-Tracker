import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type {
  Room,
  Machine,
  PublicReport,
  StoredReport,
} from "../types";
import { computeStatus } from "../lib/status";

function loadData<T>(filename: string): T {
  const path = resolve(
    __dirname,
    "../../../data",
    filename
  );

  return JSON.parse(
    readFileSync(path, "utf8")
  ) as T;
}

export const rooms = loadData<Room[]>("rooms.json");

export const machines =
  loadData<Machine[]>("machines.json");

export const reports: StoredReport[] =
  loadData<PublicReport[]>("reports.json").map(
    (report, index) => ({
      ...report,
      deviceHash: "mock-device-" + index,
    })
  );

export function getMachineReports(
  code: string
): StoredReport[] {
  return reports.filter(
    (report) => report.machineCode === code
  );
}

export function refreshMachine(
  machine: Machine
): Machine {
  Object.assign(
    machine,
    computeStatus(
      getMachineReports(machine.code),
      Date.now()
    )
  );

  return machine;
}

export function toPublicReport(
  report: StoredReport
): PublicReport {
  return {
    id: report.id,
    machineCode: report.machineCode,
    outcome: report.outcome,
    ...(report.setting !== undefined
      ? { setting: report.setting }
      : {}),
    ...(report.symptom !== undefined
      ? { symptom: report.symptom }
      : {}),
    createdAt: report.createdAt,
  };
}

import type { Storage } from "./storage";

export const memoryStorage: Storage = {
  async listRooms() {
    return rooms;
  },

  async getRoom(roomId) {
    return rooms.find(
      (room) => room.roomId === roomId
    );
  },

  async listMachines(roomId) {
    return machines.filter(
      (machine) => machine.roomId === roomId
    );
  },

  async getMachine(code) {
    return machines.find(
      (machine) => machine.code === code
    );
  },

  async listReports(machineCode) {
    return getMachineReports(machineCode);
  },

  async getReport(id) {
    return reports.find(
      (report) => report.id === id
    );
  },

  async createReport(report) {
    reports.push(report);
  },

  async undoReport(report, undoneAt) {
    const stored = reports.find(
      (item) => item.id === report.id
    );

    if (stored) {
      stored.undoneAt ??= undoneAt;
    }
  },

  async saveMachine(machine) {
    const stored = machines.find(
      (item) => item.code === machine.code
    );

    if (stored) {
      Object.assign(stored, machine);
    }
  },
};
