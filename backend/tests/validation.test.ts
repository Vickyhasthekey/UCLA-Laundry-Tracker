import { describe, it, expect } from "vitest";
import { validateReport } from "../src/lib/validation";

describe("validateReport", () => {
  it("accepts a valid washer report", () => {
    expect(
      validateReport(
        {
          outcome: "worked_fine",
          setting: "cold",
        },
        "washer"
      )
    ).toEqual({
      outcome: "worked_fine",
      setting: "cold",
    });
  });

  it("accepts a valid dryer problem", () => {
    expect(
      validateReport(
        {
          outcome: "problem",
          symptom: "no_heat",
        },
        "dryer"
      )
    ).toEqual({
      outcome: "problem",
      symptom: "no_heat",
    });
  });

  it("rejects an invalid outcome", () => {
    expect(() =>
      validateReport(
        { outcome: "maybe" },
        "washer"
      )
    ).toThrow();
  });

  it("rejects a dryer setting on a washer", () => {
    expect(() =>
      validateReport(
        {
          outcome: "worked_fine",
          setting: "high_heat",
        },
        "washer"
      )
    ).toThrow();
  });

  it("rejects free-text fields", () => {
    expect(() =>
      validateReport(
        {
          outcome: "problem",
          symptom: "no_heat",
          comment: "Broken",
        },
        "dryer"
      )
    ).toThrow();
  });

  it("rejects a filled honeypot", () => {
    expect(() =>
      validateReport(
        {
          outcome: "problem",
          symptom: "no_heat",
          honeypot: "spam",
        },
        "dryer"
      )
    ).toThrow();
  });

  it("rejects missing settings", () => {
    expect(() =>
      validateReport(
        { outcome: "worked_fine" },
        "washer"
      )
    ).toThrow();
  });

  it("rejects both setting and symptom", () => {
    expect(() =>
      validateReport(
        {
          outcome: "problem",
          setting: "cold",
          symptom: "wont_start",
        },
        "washer"
      )
    ).toThrow();
  });

  it("rejects null and arrays", () => {
    expect(() =>
      validateReport(null, "washer")
    ).toThrow();

    expect(() =>
      validateReport([], "washer")
    ).toThrow();
  });

  it("rejects client-generated report IDs", () => {
    expect(() =>
      validateReport(
        {
          id: "fake-id",
          outcome: "worked_fine",
          setting: "cold",
        },
        "washer"
      )
    ).toThrow();
  });
});
