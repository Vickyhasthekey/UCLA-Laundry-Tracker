import { beforeEach, describe, expect, it } from "vitest";
import { handleApi } from "../src/handlers/api";
import type { ApiRequest } from "../src/handlers/api";
import {
  memoryStorage,
  machines,
  reports,
  rooms,
} from "../src/db/memory";
import { MemoryRateLimiter } from "../src/lib/rateLimit";

const SECRET = "integration-test-secret";

const DEVICE_A = "11111111-1111-4111-8111-111111111111";
const DEVICE_B = "22222222-2222-4222-8222-222222222222";

const originalMachines = structuredClone(machines);
const originalReports = structuredClone(reports);
const originalRooms = structuredClone(rooms);

let limiter: MemoryRateLimiter;

beforeEach(() => {
  machines.splice(
    0, machines.length,
    ...structuredClone(originalMachines)
  );

  rooms.splice(
    0, rooms.length,
    ...structuredClone(originalRooms)
  );

  reports.splice(0, reports.length);

  limiter = new MemoryRateLimiter();
});

async function request(input: ApiRequest) {
  const result = await handleApi(
    {
      ip: "127.0.0.1",
      ...input,
    },
    SECRET,
    memoryStorage,
    limiter
  );

  return {
    statusCode: result.statusCode,
    body: result.body as any,
  };
}

async function submit(deviceId = DEVICE_A) {
  return request({
    method: "POST",
    path: "/machines/rw15/reports",
    deviceId,
    body: {
      outcome: "worked_fine",
      setting: "cold",
    },
  });
}

describe("API integration", () => {
  it("returns health status", async () => {
    const result = await request({
      method: "GET",
      path: "/health",
    });

    expect(result.statusCode).toBe(200);
    expect(result.body.status).toBe("ok");
  });

  it("lists laundry rooms", async () => {
    const result = await request({
      method: "GET",
      path: "/rooms",
    });

    expect(result.statusCode).toBe(200);
    expect(result.body.rooms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ roomId: "r-demo" }),
      ])
    );
  });

  it("lists machines and status summaries", async () => {
    const result = await request({
      method: "GET",
      path: "/rooms/r-demo/machines",
    });

    expect(result.statusCode).toBe(200);
    expect(result.body.machines).toHaveLength(4);
    expect(result.body.summary.washer.total).toBe(2);
    expect(result.body.summary.dryer.total).toBe(2);
    expect(result.body.summary.washer.unknown).toBe(2);
  });

  it("returns machine details", async () => {
    const result = await request({
      method: "GET",
      path: "/machines/rw15",
    });

    expect(result.statusCode).toBe(200);
    expect(result.body.machine.code).toBe("rw15");
    expect(result.body.machine.status).toBe("unknown");
    expect(result.body.recentReports).toEqual([]);
  });

  it("creates a valid report and updates status", async () => {
    const result = await submit();

    expect(result.statusCode).toBe(201);
    expect(result.body.report.id).toBeDefined();
    expect(result.body.report.createdAt).toBeDefined();
    expect(result.body.machine.status).toBe("works");
    expect(reports).toHaveLength(1);

    expect(
      machines.find(m => m.code === "rw15")?.status
    ).toBe("works");
  });

  it("rejects an invalid report", async () => {
    const result = await request({
      method: "POST",
      path: "/machines/rw15/reports",
      deviceId: DEVICE_A,
      body: {
        outcome: "invalid",
      },
    });

    expect(result.statusCode).toBe(400);
    expect(reports).toHaveLength(0);
  });

  it("rejects a missing device ID", async () => {
    const result = await request({
      method: "POST",
      path: "/machines/rw15/reports",
      body: {
        outcome: "worked_fine",
        setting: "cold",
      },
    });

    expect(result.statusCode).toBe(400);
    expect(reports).toHaveLength(0);
  });

  it("rate limits repeated reports", async () => {
    expect((await submit()).statusCode).toBe(201);

    const result = await submit();

    expect(result.statusCode).toBe(429);
    expect(reports).toHaveLength(1);
  });

  it("allows a different device to report", async () => {
    expect((await submit(DEVICE_A)).statusCode).toBe(201);
    expect((await submit(DEVICE_B)).statusCode).toBe(201);

    expect(reports).toHaveLength(2);
  });

  it("rejects undo from another device", async () => {
    const created = await submit();

    const result = await request({
      method: "DELETE",
      path: `/reports/${created.body.report.id}`,
      deviceId: DEVICE_B,
    });

    expect(result.statusCode).toBe(403);
    expect(reports[0].undoneAt).toBeUndefined();
  });

  it("allows the owner to undo a report", async () => {
    const created = await submit();

    const result = await request({
      method: "DELETE",
      path: `/reports/${created.body.report.id}`,
      deviceId: DEVICE_A,
    });

    expect(result.statusCode).toBe(200);
    expect(result.body.undone).toBe(true);
    expect(result.body.machine.status).toBe("unknown");
    expect(reports[0].undoneAt).toBeDefined();
  });

  it("excludes undone reports from public results", async () => {
    const created = await submit();

    await request({
      method: "DELETE",
      path: `/reports/${created.body.report.id}`,
      deviceId: DEVICE_A,
    });

    const result = await request({
      method: "GET",
      path: "/machines/rw15",
    });

    expect(result.statusCode).toBe(200);
    expect(result.body.recentReports).toEqual([]);
    expect(result.body.machine.status).toBe("unknown");
  });

  it("supports repeated undo safely", async () => {
    const created = await submit();

    const input = {
      method: "DELETE",
      path: `/reports/${created.body.report.id}`,
      deviceId: DEVICE_A,
    };

    expect((await request(input)).statusCode).toBe(200);

    const undoneAt = reports[0].undoneAt;

    expect((await request(input)).statusCode).toBe(200);
    expect(reports[0].undoneAt).toBe(undoneAt);
  });

  it("does not expose private report fields", async () => {
    const created = await submit();

    expect(created.body.report).not.toHaveProperty("deviceHash");

    const result = await request({
      method: "GET",
      path: "/machines/rw15",
    });

    expect(result.body.recentReports).toHaveLength(1);
    expect(result.body.recentReports[0])
      .not.toHaveProperty("deviceHash");
    expect(result.body.recentReports[0])
      .not.toHaveProperty("undoneAt");
  });

  it("returns 404 for an unknown machine", async () => {
    const result = await request({
      method: "GET",
      path: "/machines/nonexistent",
    });

    expect(result.statusCode).toBe(404);
    expect(result.body.error.code).toBe("MACHINE_NOT_FOUND");
  });

  it("returns 404 for an unknown room", async () => {
    const result = await request({
      method: "GET",
      path: "/rooms/nonexistent/machines",
    });

    expect(result.statusCode).toBe(404);
    expect(result.body.error.code).toBe("ROOM_NOT_FOUND");
  });

  it("returns 404 for an unknown endpoint", async () => {
    const result = await request({
      method: "GET",
      path: "/nonexistent",
    });

    expect(result.statusCode).toBe(404);
  });
});
