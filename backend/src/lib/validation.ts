import { SETTINGS, SYMPTOMS } from "./constants";
import { ApiError } from "./errors";
import type { MachineType } from "../types";

export type ReportInput =
  | {
      outcome: "worked_fine";
      setting: string;
    }
  | {
      outcome: "problem";
      symptom: string;
    };

function invalid(message: string): never {
  throw new ApiError(
    400,
    "VALIDATION_ERROR",
    message
  );
}

export function validateReport(
  body: unknown,
  machineType: MachineType
): ReportInput {
  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body)
  ) {
    invalid("Report must be a JSON object");
  }

  const input = body as Record<string, unknown>;

  const allowedFields = new Set([
    "outcome",
    "setting",
    "symptom",
    "honeypot",
  ]);

  for (const key of Object.keys(input)) {
    if (!allowedFields.has(key)) {
      invalid("Unknown field: " + key);
    }
  }

  if (
    "honeypot" in input &&
    input.honeypot !== ""
  ) {
    invalid("Invalid report input");
  }

  if (input.outcome === "worked_fine") {
    if ("symptom" in input) {
      invalid("Successful reports cannot include symptoms");
    }

    const settings: readonly string[] =
      SETTINGS[machineType];

    if (
      typeof input.setting !== "string" ||
      !settings.includes(input.setting)
    ) {
      invalid("Invalid setting for this machine");
    }

    return {
      outcome: "worked_fine",
      setting: input.setting,
    };
  }

  if (input.outcome === "problem") {
    if ("setting" in input) {
      invalid("Problem reports cannot include settings");
    }

    const symptoms: readonly string[] =
      SYMPTOMS[machineType];

    if (
      typeof input.symptom !== "string" ||
      !symptoms.includes(input.symptom)
    ) {
      invalid("Invalid symptom for this machine");
    }

    return {
      outcome: "problem",
      symptom: input.symptom,
    };
  }

  invalid("Invalid outcome");
}
