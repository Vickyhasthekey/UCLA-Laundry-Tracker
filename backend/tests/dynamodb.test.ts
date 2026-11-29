import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from "vitest";

import {
  QueryCommand,
  GetCommand,
  UpdateCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";

const { send } = vi.hoisted(() => ({
  send: vi.fn(),
}));

vi.mock("../src/db/client", () => ({
  db: { send },
  requiredEnv: (name: string) => name,
}));

import { DynamoStorage } from "../src/db/dynamodb";
import type { StoredReport } from "../src/types";

const machine = {
  roomId: "r-demo",
  machineId: "r-demo:rw15",
  code: "rw15",
  label: "Washer 15",
  type: "washer",
  status: "unknown",
  reason: "No recent reports",
  lastReportAt: null,
  reportVersion: 3,
};

const report: StoredReport = {
  id: "00000000-0000-4000-8000-000000000001",
  machineCode: "rw15",
  outcome: "problem",
  symptom: "wont_start",
  deviceHash: "test-device-hash",
  createdAt: "2026-11-29T17:00:00.000Z",
};

const reportItem = {
  ...report,
  reportId: report.id,
  machineId: machine.machineId,
  reportKey: `${report.createdAt}#${report.id}`,
};

const undoneAt = "2026-11-29T18:00:00.000Z";

let storage: DynamoStorage;

function mockDatabase(
  onUpdate: (input: any) => unknown = () => ({})
) {
  send.mockImplementation(async (command) => {
    const input = command.input;

    if (command instanceof QueryCommand) {
      if (input.IndexName === "ByCode") {
        return { Items: [machine] };
      }

      if (input.IndexName === "ByReportId") {
        return { Items: [reportItem] };
      }

      if (input.TableName === "REPORTS_TABLE") {
        return { Items: [reportItem] };
      }
    }

    if (command instanceof GetCommand) {
      if (input.TableName === "MACHINES_TABLE") {
        return { Item: { ...machine } };
      }

      if (input.TableName === "REPORTS_TABLE") {
        return { Item: { ...reportItem } };
      }
    }

    if (command instanceof UpdateCommand) {
      return onUpdate(input);
    }

    if (command instanceof TransactWriteCommand) {
      return {};
    }

    throw new Error("Unexpected database command");
  });
}

function updates() {
  return send.mock.calls
    .map(call => call[0])
    .filter(command => command instanceof UpdateCommand);
}

function transactions() {
  return send.mock.calls
    .map(call => call[0])
    .filter(command =>
      command instanceof TransactWriteCommand
    );
}

beforeEach(() => {
  send.mockReset();
  machine.reportVersion = 3;

  vi.useFakeTimers({
    toFake: ["Date"],
  });

  vi.setSystemTime(
    new Date("2026-11-29T18:00:00.000Z")
  );

  storage = new DynamoStorage();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Conditional machine status update", () => {
  it("saves status using the current report version", async () => {
    mockDatabase();

    const result =
      await storage.refreshMachineStatus("rw15");

    expect(result.status).toBe("broken");
    expect(updates()).toHaveLength(1);

    const input = updates()[0].input;

    expect(
      input.ExpressionAttributeValues[":version"]
    ).toBe(3);

    expect(input.ConditionExpression).toContain(
      "reportVersion = :version"
    );

    expect(input.ConditionExpression).toContain(
      "statusComputedAt <= :computedAt"
    );
  });

  it("does not expose internal version fields", async () => {
    mockDatabase();

    const result =
      await storage.refreshMachineStatus("rw15");

    expect(result).not.toHaveProperty("reportVersion");
    expect(result).not.toHaveProperty("statusComputedAt");
    expect(result).not.toHaveProperty("machineId");
  });

  it("retries with the latest version after a conflict", async () => {
    let attempts = 0;

    mockDatabase(() => {
      attempts++;

      if (attempts === 1) {
        machine.reportVersion = 4;

        throw Object.assign(
          new Error("Version conflict"),
          { name: "ConditionalCheckFailedException" }
        );
      }

      return {};
    });

    await storage.refreshMachineStatus("rw15");

    expect(updates()).toHaveLength(2);

    expect(
      updates()[0].input.ExpressionAttributeValues[":version"]
    ).toBe(3);

    expect(
      updates()[1].input.ExpressionAttributeValues[":version"]
    ).toBe(4);
  });

  it("stops writing after five version conflicts", async () => {
    mockDatabase(() => {
      throw Object.assign(
        new Error("Version conflict"),
        { name: "ConditionalCheckFailedException" }
      );
    });

    const result =
      await storage.refreshMachineStatus("rw15");

    expect(updates()).toHaveLength(5);
    expect(result.status).toBe("broken");
  });

  it("propagates unexpected database errors", async () => {
    const error = new Error("Database unavailable");

    mockDatabase(() => {
      throw error;
    });

    await expect(
      storage.refreshMachineStatus("rw15")
    ).rejects.toBe(error);

    expect(updates()).toHaveLength(1);
  });
});

describe("Atomic report undo", () => {
  it("undoes the report and increments version atomically", async () => {
    mockDatabase();

    await storage.undoReport(report, undoneAt);

    expect(transactions()).toHaveLength(1);

    const writes =
      transactions()[0].input.TransactItems;

    expect(writes).toHaveLength(2);

    expect(writes[0].Update.TableName).toBe(
      "REPORTS_TABLE"
    );

    expect(writes[0].Update.UpdateExpression).toBe(
      "SET undoneAt = :time"
    );

    expect(writes[0].Update.ConditionExpression).toContain(
      "deviceHash = :device"
    );

    expect(writes[1].Update.TableName).toBe(
      "MACHINES_TABLE"
    );

    expect(writes[1].Update.UpdateExpression).toBe(
      "ADD reportVersion :one"
    );
  });

  it("does not write when a report is already undone", async () => {
    send
      .mockResolvedValueOnce({
        Items: [reportItem],
      })
      .mockResolvedValueOnce({
        Item: {
          ...reportItem,
          undoneAt,
        },
      });

    await storage.undoReport(report, undoneAt);

    expect(transactions()).toHaveLength(0);
  });

  it("handles a concurrent successful undo", async () => {
    send
      .mockResolvedValueOnce({ Items: [reportItem] })
      .mockResolvedValueOnce({ Item: reportItem })
      .mockResolvedValueOnce({ Items: [machine] })
      .mockResolvedValueOnce({ Item: machine })
      .mockRejectedValueOnce({
        name: "TransactionCanceledException",
      })
      .mockResolvedValueOnce({ Items: [reportItem] })
      .mockResolvedValueOnce({
        Item: {
          ...reportItem,
          undoneAt,
        },
      });

    await expect(
      storage.undoReport(report, undoneAt)
    ).resolves.toBeUndefined();

    expect(transactions()).toHaveLength(1);
  });
});

describe("Report lookup consistency", () => {
  it("retries when the GSI has not caught up", async () => {
    send
      .mockResolvedValueOnce({ Items: [] })
      .mockResolvedValueOnce({ Items: [reportItem] })
      .mockResolvedValueOnce({ Item: reportItem });

    const result = await storage.getReport(report.id);

    expect(result?.id).toBe(report.id);
    expect(send).toHaveBeenCalledTimes(3);

    expect(
      send.mock.calls[2][0].input.ConsistentRead
    ).toBe(true);
  });

  it("returns undefined after five unsuccessful lookups", async () => {
    send.mockResolvedValue({ Items: [] });

    const result = await storage.getReport(report.id);

    expect(result).toBeUndefined();
    expect(send).toHaveBeenCalledTimes(5);
  });
});

describe("Report write safety", () => {
  it("rejects direct writes that bypass atomic rate limiting", async () => {
    await expect(
      storage.createReport(report)
    ).rejects.toThrow(
      "DynamoDB reports must use createReportWithRateLimit"
    );

    expect(send).not.toHaveBeenCalled();
  });
});
