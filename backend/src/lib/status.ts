import type { Machine, StoredReport } from "../types";

export const HALF_LIFE_HOURS = 24;
export const MAX_REPORT_AGE_HOURS = 72;
export const NEWEST_REPORT_MULTIPLIER = 2;

const HOUR_MS = 60 * 60 * 1000;

export type StatusResult = Pick<
  Machine,
  "status" | "reason" | "lastReportAt"
>;

const symptomLabels: Record<string, string> = {
  wont_start: "Won't start",
  wont_drain: "Won't drain",
  clothes_still_dirty: "Clothes still dirty",
  leaking: "Leaking",
  unusual_noise: "Unusual noise",
  no_heat: "No heat",
  clothes_still_wet: "Clothes still wet",
  overheating: "Overheating",
};

export function computeStatus(
  reports: readonly StoredReport[],
  now: number
): StatusResult {
  // Ignore undone reports and invalid timestamps.
  const active = reports
    .filter((report) => {
      const time = Date.parse(report.createdAt);
      return (
        !report.undoneAt &&
        Number.isFinite(time) &&
        time <= now
      );
    })
    .sort(
      (a, b) =>
        Date.parse(b.createdAt) -
          Date.parse(a.createdAt) ||
        b.id.localeCompare(a.id)
    );

  const lastReportAt = active[0]?.createdAt ?? null;

  // Keep only the latest active report per device.
  const seenDevices = new Set<string>();

  const recent = active.filter((report) => {
    const ageHours =
      (now - Date.parse(report.createdAt)) / HOUR_MS;

    if (ageHours >= MAX_REPORT_AGE_HOURS) {
      return false;
    }

    if (seenDevices.has(report.deviceHash)) {
      return false;
    }

    seenDevices.add(report.deviceHash);
    return true;
  });

  if (recent.length === 0) {
    return {
      status: "unknown",
      reason: "No recent reports",
      lastReportAt,
    };
  }

  let worksWeight = 0;
  let problemWeight = 0;

  const symptomWeights = new Map<string, number>();

  recent.forEach((report, index) => {
    const ageHours =
      (now - Date.parse(report.createdAt)) / HOUR_MS;

    let weight = Math.pow(
      0.5,
      ageHours / HALF_LIFE_HOURS
    );

    if (index === 0) {
      weight *= NEWEST_REPORT_MULTIPLIER;
    }

    if (report.outcome === "worked_fine") {
      worksWeight += weight;
    } else {
      problemWeight += weight;

      if (report.symptom) {
        symptomWeights.set(
          report.symptom,
          (symptomWeights.get(report.symptom) ?? 0) +
            weight
        );
      }
    }
  });

  const totalWeight = worksWeight + problemWeight;
  const worksRatio = worksWeight / totalWeight;
  const problemRatio = problemWeight / totalWeight;

  const topSymptom = [...symptomWeights.entries()]
    .sort((a, b) => b[1] - a[1])[0]?.[0];

  const problemReason = topSymptom
    ? symptomLabels[topSymptom] ?? "Reported problem"
    : "Reported problem";

  if (worksRatio >= 0.6) {
    return {
      status: "works",
      reason: "Recent successful report",
      lastReportAt,
    };
  }

  if (problemRatio >= 0.75) {
    return {
      status: "broken",
      reason: problemReason,
      lastReportAt,
    };
  }

  return {
    status: "caution",
    reason: problemReason,
    lastReportAt,
  };
}
