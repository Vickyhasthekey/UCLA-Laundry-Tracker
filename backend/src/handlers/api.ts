import { randomUUID } from "node:crypto";
import type { Storage } from "../db/storage";
import type { RateLimiter } from "../lib/rateLimiter";
import { computeStatus } from "../lib/status";
import { toPublicReport } from "../lib/serializer";
import { validateReport } from "../lib/validation";
import { hashDeviceId } from "../lib/device";
import { ApiError } from "../lib/errors";
import type { Machine, StoredReport } from "../types";

export interface ApiRequest {
  method: string;
  path: string;
  deviceId?: string;
  ip?: string;
  body?: unknown;
}

export interface ApiResponse {
  statusCode: number;
  body: unknown;
}

function summarize(items: Machine[]) {
  return {
    total: items.length,
    works: items.filter(m => m.status === "works").length,
    caution: items.filter(m => m.status === "caution").length,
    broken: items.filter(m => m.status === "broken").length,
    unknown: items.filter(m => m.status === "unknown").length,
  };
}

export async function handleApi(
  request: ApiRequest,
  secret: string,
  storage: Storage,
  rateLimiter: RateLimiter
): Promise<ApiResponse> {

  async function findMachine(code: string): Promise<Machine> {
    const machine = await storage.getMachine(code);

    if (!machine) {
      throw new ApiError(
        404,
        "MACHINE_NOT_FOUND",
        "Machine not found"
      );
    }

    return machine;
  }

  async function refreshMachine(
    machine: Machine,
    persist = false
  ): Promise<Machine> {
    if (persist && storage.refreshMachineStatus) {
      return storage.refreshMachineStatus(machine.code);
    }

    const reports = await storage.listReports(machine.code);

    const updated = {
      ...machine,
      ...computeStatus(reports, Date.now()),
    };

    if (persist) {
      await storage.saveMachine(updated);
    }

    return updated;
  }

  try {
    const { method, path, body, deviceId } = request;

    // GET /health
    if (method === "GET" && path === "/health") {
      return {
        statusCode: 200,
        body: { status: "ok" },
      };
    }

    // GET /rooms
    if (method === "GET" && path === "/rooms") {
      return {
        statusCode: 200,
        body: {
          rooms: await storage.listRooms(),
        },
      };
    }

    // GET /rooms/{roomId}/machines
    const roomMatch = path.match(
      /^\/rooms\/([^/]+)\/machines$/
    );

    if (method === "GET" && roomMatch) {
      const roomId = roomMatch[1];
      const room = await storage.getRoom(roomId);

      if (!room) {
        throw new ApiError(
          404,
          "ROOM_NOT_FOUND",
          "Room not found"
        );
      }

      const machines = await storage.listMachines(roomId);

      const items = await Promise.all(
        machines.map(machine => refreshMachine(machine))
      );

      return {
        statusCode: 200,
        body: {
          roomId,
          machines: items,
          summary: {
            washer: summarize(
              items.filter(m => m.type === "washer")
            ),
            dryer: summarize(
              items.filter(m => m.type === "dryer")
            ),
          },
        },
      };
    }

    // GET /machines/{code}
    const machineMatch = path.match(
      /^\/machines\/([^/]+)$/
    );

    if (method === "GET" && machineMatch) {
      const machine = await refreshMachine(
        await findMachine(machineMatch[1])
      );

      const reports = await storage.listReports(machine.code);

      const recentReports = reports
        .filter(r => !r.undoneAt)
        .sort(
          (a, b) =>
            Date.parse(b.createdAt) -
            Date.parse(a.createdAt)
        )
        .slice(0, 20)
        .map(toPublicReport);

      return {
        statusCode: 200,
        body: { machine, recentReports },
      };
    }

    // POST /machines/{code}/reports
    const reportMatch = path.match(
      /^\/machines\/([^/]+)\/reports$/
    );

    if (method === "POST" && reportMatch) {
      const machine = await findMachine(reportMatch[1]);

      const deviceHash = hashDeviceId(
        deviceId ?? "",
        secret
      );

      const input = validateReport(body, machine.type);



      const report: StoredReport = {
        id: randomUUID(),
        machineCode: machine.code,
        ...input,
        deviceHash,
        createdAt: new Date().toISOString(),
      };

      if (storage.createReportWithRateLimit) {
        if (!request.ip) {
          throw new ApiError(
            400,
            "MISSING_SOURCE_IP",
            "Missing request source IP"
          );
        }

        await storage.createReportWithRateLimit(
          report,
          request.ip,
          secret
        );
      } else {
        await rateLimiter.consume(
          deviceHash,
          machine.code,
          request.ip ?? "local"
        );

        await storage.createReport(report);
      }

      const updated = await refreshMachine(machine, true);

      return {
        statusCode: 201,
        body: {
          report: toPublicReport(report),
          machine: updated,
        },
      };
    }

    // DELETE /reports/{id}
    const undoMatch = path.match(
      /^\/reports\/([^/]+)$/
    );

    if (method === "DELETE" && undoMatch) {
      const deviceHash = hashDeviceId(
        deviceId ?? "",
        secret
      );

      const report = await storage.getReport(undoMatch[1]);

      if (!report) {
        throw new ApiError(
          404,
          "REPORT_NOT_FOUND",
          "Report not found"
        );
      }

      if (report.deviceHash !== deviceHash) {
        throw new ApiError(
          403,
          "FORBIDDEN",
          "Report belongs to another device"
        );
      }

      if (!report.undoneAt) {
        await storage.undoReport(
          report,
          new Date().toISOString()
        );
      }

      const machine = await refreshMachine(
        await findMachine(report.machineCode),
        true
      );

      return {
        statusCode: 200,
        body: {
          undone: true,
          machine,
        },
      };
    }

    throw new ApiError(
      404,
      "NOT_FOUND",
      "Endpoint not found"
    );

  } catch (error) {
    if (error instanceof ApiError) {
      return {
        statusCode: error.statusCode,
        body: {
          error: {
            code: error.code,
            message: error.message,
          },
        },
      };
    }

    console.error(error);

    return {
      statusCode: 500,
      body: {
        error: {
          code: "INTERNAL_ERROR",
          message: "Internal server error",
        },
      },
    };
  }
}
