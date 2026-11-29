import { describe, it, expect } from "vitest";
import { computeStatus } from "../src/lib/status";
import type { StoredReport } from "../src/types";

const NOW = Date.parse("2026-11-29T18:00:00Z");
const HOUR = 60 * 60 * 1000;

function makeReport(
  id: string,
  deviceHash: string,
  outcome: StoredReport["outcome"],
  ageHours: number,
  symptom?: string
): StoredReport {
  return {
    id,
    deviceHash,
    machineCode: "rd15",
    outcome,
    createdAt: new Date(
      NOW - ageHours * HOUR
    ).toISOString(),
    ...(outcome === "worked_fine"
      ? { setting: "low_heat" }
      : { symptom: symptom ?? "no_heat" }),
  };
}

describe("computeStatus", () => {
  it("returns unknown when there are no reports", () => {
    expect(computeStatus([], NOW).status)
      .toBe("unknown");
  });

  it("returns works after a successful report", () => {
    const reports = [
      makeReport("1", "device-a", "worked_fine", 1),
    ];

    expect(computeStatus(reports, NOW).status)
      .toBe("works");
  });

  it("returns broken after a problem report", () => {
    const reports = [
      makeReport("1", "device-a", "problem", 1),
    ];

    const result = computeStatus(reports, NOW);

    expect(result.status).toBe("broken");
    expect(result.reason).toBe("No heat");
  });

  it("returns unknown when reports are stale", () => {
    const reports = [
      makeReport("1", "device-a", "problem", 80),
    ];

    expect(computeStatus(reports, NOW).status)
      .toBe("unknown");
  });

  it("counts only the latest report per device", () => {
    const reports = [
      makeReport("1", "device-a", "problem", 5),
      makeReport("2", "device-a", "worked_fine", 1),
    ];

    expect(computeStatus(reports, NOW).status)
      .toBe("works");
  });

  it("gives the newest report extra weight", () => {
    const reports = [
      makeReport("1", "device-a", "problem", 12),
      makeReport("2", "device-b", "worked_fine", 1),
    ];

    expect(computeStatus(reports, NOW).status)
      .toBe("works");
  });

  it("returns caution for conflicting evidence", () => {
    const reports = [
      makeReport("1", "device-a", "worked_fine", 2),
      makeReport("2", "device-b", "problem", 1),
    ];

    expect(computeStatus(reports, NOW).status)
      .toBe("caution");
  });

  it("ignores undone reports", () => {
    const reports = [
      {
        ...makeReport("1", "device-a", "problem", 1),
        undoneAt: new Date(NOW).toISOString(),
      },
    ];

    expect(computeStatus(reports, NOW).status)
      .toBe("unknown");
  });

  it("restores previous evidence after undo", () => {
    const reports = [
      makeReport("1", "device-a", "worked_fine", 2),
      {
        ...makeReport("2", "device-a", "problem", 1),
        undoneAt: new Date(NOW).toISOString(),
      },
    ];

    expect(computeStatus(reports, NOW).status)
      .toBe("works");
  });

  it("preserves lastReportAt for stale evidence", () => {
    const report = makeReport(
      "1", "device-a", "problem", 80
    );

    expect(computeStatus([report], NOW).lastReportAt)
      .toBe(report.createdAt);
  });
});
