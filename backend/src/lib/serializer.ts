import type {
  PublicReport,
  StoredReport,
} from "../types";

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
