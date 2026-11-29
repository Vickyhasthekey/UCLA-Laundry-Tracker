import { describe, it, expect } from "vitest";
import {
  validateDeviceId,
  hashDeviceId,
} from "../src/lib/device";

const ID = "550e8400-e29b-41d4-a716-446655440000";
const SECRET = "test-only-secret";

describe("device identification", () => {
  it("accepts a valid UUID", () => {
    expect(validateDeviceId(ID)).toBe(ID);
  });

  it("rejects an invalid UUID", () => {
    expect(() =>
      validateDeviceId("invalid")
    ).toThrow();
  });

  it("rejects a missing device ID", () => {
    expect(() =>
      validateDeviceId(undefined)
    ).toThrow();
  });

  it("generates a consistent hash", () => {
    expect(hashDeviceId(ID, SECRET))
      .toBe(hashDeviceId(ID, SECRET));
  });

  it("generates a 64-character hash", () => {
    expect(hashDeviceId(ID, SECRET))
      .toMatch(/^[0-9a-f]{64}$/);
  });

  it("generates different hashes with different secrets", () => {
    expect(hashDeviceId(ID, SECRET))
      .not.toBe(hashDeviceId(ID, "another-secret"));
  });

  it("rejects an empty secret", () => {
    expect(() =>
      hashDeviceId(ID, "")
    ).toThrow();
  });
});

describe("Device hash compatibility", () => {
  it("matches the infrastructure device hash format", async () => {
    const { createHmac } = await import("node:crypto");

    const expected = createHmac("sha256", SECRET)
      .update("device:" + ID)
      .digest("hex");

    expect(hashDeviceId(ID, SECRET)).toBe(expected);
  });

  it("normalizes uppercase UUIDs before hashing", () => {
    expect(hashDeviceId(ID.toUpperCase(), SECRET))
      .toBe(hashDeviceId(ID, SECRET));
  });

  it("separates device and IP hash namespaces", async () => {
    const { createHmac } = await import("node:crypto");

    const ipNamespaceHash = createHmac("sha256", SECRET)
      .update("ip:" + ID)
      .digest("hex");

    expect(hashDeviceId(ID, SECRET))
      .not.toBe(ipNamespaceHash);
  });
});
