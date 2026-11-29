import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
} from "vitest";

import { createHmac } from "node:crypto";

const { send } = vi.hoisted(() => ({
  send: vi.fn(),
}));

vi.mock("../src/db/client", () => ({
  db: { send },
  requiredEnv: (name: string) => name,
}));

import {
  writeReportTransaction,
} from "../src/db/reportTransaction";

import type { StoredReport } from "../src/types";

const report: StoredReport = {
  id: "00000000-0000-4000-8000-000000000001",
  machineCode: "rw15",
  outcome: "problem",
  symptom: "wont_start",
  deviceHash: "test-device-hash",
  createdAt: "2026-11-29T17:00:00.000Z",
};

const machineId = "r-demo:rw15";
const ip = "192.0.2.1";
const secret = "test-secret";

function submit() {
  return writeReportTransaction(
    report,
    machineId,
    ip,
    secret,
    "r-demo"
  );
}

describe("DynamoDB report transaction", () => {
  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({});
  });

  it("submits all five writes in one transaction", async () => {
    await submit();

    expect(send).toHaveBeenCalledTimes(1);

    const input = send.mock.calls[0][0].input;

    expect(input.TransactItems).toHaveLength(5);
    expect(input.ClientRequestToken).toBe(report.id);
  });

  it("increments the machine report version atomically", async () => {
    await submit();

    const update =
      send.mock.calls[0][0].input.TransactItems[4].Update;

    expect(update.TableName).toBe("MACHINES_TABLE");

    expect(update.Key).toEqual({
      roomId: "r-demo",
      machineId,
    });

    expect(update.UpdateExpression).toBe(
      "ADD reportVersion :one"
    );
  });

  it("enforces the machine cooldown", async () => {
    await submit();

    const input = send.mock.calls[0][0].input;
    const put = input.TransactItems[0].Put;

    const now = Date.parse(report.createdAt) / 1000;

    expect(put.Item.expiresAt).toBe(now + 180);
    expect(put.ConditionExpression).toContain(
      "expiresAt <= :now"
    );
  });

  it("enforces the daily device limit", async () => {
    await submit();

    const update =
      send.mock.calls[0][0].input.TransactItems[1].Update;

    expect(
      update.ExpressionAttributeValues[":maximum"]
    ).toBe(30);
  });

  it("enforces the daily IP limit", async () => {
    await submit();

    const update =
      send.mock.calls[0][0].input.TransactItems[2].Update;

    expect(
      update.ExpressionAttributeValues[":maximum"]
    ).toBe(300);
  });

  it("hashes the IP before storage", async () => {
    await submit();

    const input = send.mock.calls[0][0].input;

    const hash = createHmac("sha256", secret)
      .update("ip:" + ip)
      .digest("hex");

    expect(
      input.TransactItems[2].Update.Key.bucketKey
    ).toContain(hash);

    expect(JSON.stringify(input)).not.toContain(ip);
  });

  it("stores the report with the correct keys", async () => {
    await submit();

    const item =
      send.mock.calls[0][0].input.TransactItems[3].Put.Item;

    expect(item.machineId).toBe(machineId);
    expect(item.reportId).toBe(report.id);
    expect(item.machineCode).toBe(report.machineCode);
    expect(item.reportKey).toBe(
      `${report.createdAt}#${report.id}`
    );
  });

  it.each([0, 1, 2])(
    "returns 429 when rate limit %i fails",
    async (index) => {
      const reasons = Array.from(
        { length: 5 },
        (_, i) => ({
          Code:
            i === index
              ? "ConditionalCheckFailed"
              : "None",
        })
      );

      send.mockRejectedValue({
        name: "TransactionCanceledException",
        CancellationReasons: reasons,
      });

      await expect(submit()).rejects.toMatchObject({
        statusCode: 429,
        code: "RATE_LIMIT_EXCEEDED",
      });
    }
  );

  it("does not misclassify database errors as rate limits", async () => {
    const error = new Error("Database unavailable");

    send.mockRejectedValue(error);

    await expect(submit()).rejects.toBe(error);
  });

  it("does not write when source IP is missing", async () => {
    await expect(
      writeReportTransaction(
        report,
        machineId,
        "",
        secret,
        "r-demo"
      )
    ).rejects.toThrow();

    expect(send).not.toHaveBeenCalled();
  });
});
