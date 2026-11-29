import { randomUUID } from "node:crypto";
import { rateLimiter } from "../lib/rateLimit";
import {
  rooms,
  machines,
  reports,
  getMachineReports,
  refreshMachine,
  toPublicReport,
} from "../db/memory";
import { validateReport } from "../lib/validation";
import { hashDeviceId } from "../lib/device";
import { ApiError } from "../lib/errors";
import type { Machine, StoredReport } from "../types";

interface ApiRequest {
  method: string;
  path: string;
  deviceId?: string;
  ip?: string;
  body?: unknown;
}

interface ApiResponse {
  statusCode: number;
  body: unknown;
}

function findMachine(code: string): Machine {
  const machine = machines.find(
    (item) => item.code === code
  );

  if (!machine) {
    throw new ApiError(
      404,
      "MACHINE_NOT_FOUND",
      "Machine not found"
    );
  }

  return machine;
}

function summarize(items: Machine[]) {
  return {
    total: items.length,
    works: items.filter(
      (m) => m.status === "works"
    ).length,
    caution: items.filter(
      (m) => m.status === "caution"
    ).length,
    broken: items.filter(
      (m) => m.status === "broken"
    ).length,
    unknown: items.filter(
      (m) => m.status === "unknown"
    ).length,
  };
}

export function handleApi(
  request: ApiRequest,
  secret: string
): ApiResponse {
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
        body: { rooms },
      };
    }

    // GET /rooms/{roomId}/machines
    const roomMatch = path.match(
      /^\/rooms\/([^/]+)\/machines$/
    );

    if (method === "GET" && roomMatch) {
      const roomId = roomMatch[1];

      if (!rooms.some((r) => r.roomId === roomId)) {
        throw new ApiError(
          404,
          "ROOM_NOT_FOUND",
          "Room not found"
        );
      }

      const items = machines
        .filter((m) => m.roomId === roomId)
        .map(refreshMachine);

      return {
        statusCode: 200,
        body: {
          roomId,
          machines: items,
          summary: {
            washer: summarize(
              items.filter((m) => m.type === "washer")
            ),
            dryer: summarize(
              items.filter((m) => m.type === "dryer")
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
      const machine = refreshMachine(
        findMachine(machineMatch[1])
      );

      const recentReports = getMachineReports(
        machine.code
      )
        .filter((r) => !r.undoneAt)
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
      const machine = findMachine(reportMatch[1]);

      const deviceHash = hashDeviceId(
        deviceId ?? "",
        secret
      );

      const input = validateReport(
        body,
        machine.type
      );

      rateLimiter.consume(
        deviceHash,
        machine.code,
        request.ip ?? "local"
      );

      const report: StoredReport = {
        id: randomUUID(),
        machineCode: machine.code,
        ...input,
        deviceHash,
        createdAt: new Date().toISOString(),
      };

      reports.push(report);
      refreshMachine(machine);

      return {
        statusCode: 201,
        body: {
          report: toPublicReport(report),
          machine,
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

      const report = reports.find(
        (r) => r.id === undoMatch[1]
      );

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

      report.undoneAt ??= new Date().toISOString();

      const machine = refreshMachine(
        findMachine(report.machineCode)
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
