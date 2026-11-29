import { computeStatus } from "../lib/status";
import { writeReportTransaction } from "./reportTransaction";
import {
  GetCommand,
  ScanCommand,
  QueryCommand,
  UpdateCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";

import { db, requiredEnv } from "./client";
import type { Storage } from "./storage";
import type {
  Room,
  Machine,
  StoredReport,
} from "../types";

type Item = Record<string, any>;

function toRoom(item: Item): Room {
  return {
    roomId: item.roomId,
    hall: item.hall ?? item.residenceHall,
    name: item.name,
  };
}

function toMachine(item: Item): Machine {
  return {
    code: item.code,
    roomId: item.roomId,
    label: item.label,
    type: item.type,
    status: item.status ?? "unknown",
    reason: item.reason ?? "No recent reports",
    lastReportAt: item.lastReportAt ?? null,
  };
}

function toReport(item: Item): StoredReport {
  return {
    id: item.reportId,
    machineCode: item.machineCode,
    outcome: item.outcome,
    setting: item.setting,
    symptom: item.symptom,
    deviceHash: item.deviceHash,
    createdAt: item.createdAt,
    undoneAt: item.undoneAt,
  };
}

export class DynamoStorage implements Storage {
  private roomsTable = requiredEnv("ROOMS_TABLE");
  private machinesTable = requiredEnv("MACHINES_TABLE");
  private reportsTable = requiredEnv("REPORTS_TABLE");

  private async findMachineItem(
    code: string
  ): Promise<Item | undefined> {
    const result = await db.send(
      new QueryCommand({
        TableName: this.machinesTable,
        IndexName: "ByCode",
        KeyConditionExpression: "#code = :code",
        ExpressionAttributeNames: {
          "#code": "code",
        },
        ExpressionAttributeValues: {
          ":code": code,
        },
        Limit: 2,
      })
    );

    if ((result.Items?.length ?? 0) > 1) {
      throw new Error("Duplicate machine code");
    }

    const indexed = result.Items?.[0];

    if (!indexed) return undefined;

    const current = await db.send(
      new GetCommand({
        TableName: this.machinesTable,
        Key: {
          roomId: indexed.roomId,
          machineId: indexed.machineId,
        },
        ConsistentRead: true,
      })
    );

    return current.Item;
  }

  async listRooms(): Promise<Room[]> {
    const items: Item[] = [];
    let cursor: Item | undefined;

    do {
      const result = await db.send(
        new ScanCommand({
          TableName: this.roomsTable,
          ExclusiveStartKey: cursor,
        })
      );

      items.push(...(result.Items ?? []));
      cursor = result.LastEvaluatedKey;
    } while (cursor);

    return items.map(toRoom);
  }

  async getRoom(
    roomId: string
  ): Promise<Room | undefined> {
    const result = await db.send(
      new GetCommand({
        TableName: this.roomsTable,
        Key: { roomId },
        ConsistentRead: true,
      })
    );

    return result.Item
      ? toRoom(result.Item)
      : undefined;
  }

  async listMachines(
    roomId: string
  ): Promise<Machine[]> {
    const items: Item[] = [];
    let cursor: Item | undefined;

    do {
      const result = await db.send(
        new QueryCommand({
          TableName: this.machinesTable,
          KeyConditionExpression: "roomId = :roomId",
          ExpressionAttributeValues: {
            ":roomId": roomId,
          },
          ConsistentRead: true,
          ExclusiveStartKey: cursor,
        })
      );

      items.push(...(result.Items ?? []));
      cursor = result.LastEvaluatedKey;
    } while (cursor);

    return items.map(toMachine);
  }

  async getMachine(
    code: string
  ): Promise<Machine | undefined> {
    const item = await this.findMachineItem(code);

    return item ? toMachine(item) : undefined;
  }

  async listReports(
    machineCode: string
  ): Promise<StoredReport[]> {
    const machine = await this.findMachineItem(machineCode);

    if (!machine) return [];

    const items: Item[] = [];
    let cursor: Item | undefined;

    do {
      const result = await db.send(
        new QueryCommand({
          TableName: this.reportsTable,
          KeyConditionExpression: "machineId = :id",
          ExpressionAttributeValues: {
            ":id": machine.machineId,
          },
          ScanIndexForward: false,
          ConsistentRead: true,
          ExclusiveStartKey: cursor,
        })
      );

      items.push(...(result.Items ?? []));
      cursor = result.LastEvaluatedKey;
    } while (cursor);

    return items
      .filter(item =>
        item.machineCode === machineCode &&
        (
          item.outcome === "worked_fine" ||
          item.outcome === "problem"
        )
      )
      .map(toReport);
  }

  private async findReportItem(
    id: string
  ): Promise<Item | undefined> {
    const delays = [0, 50, 100, 200, 400];

    for (const delay of delays) {
      if (delay > 0) {
        await new Promise<void>(resolve =>
          setTimeout(resolve, delay)
        );
      }

      const item = await this.queryReportItem(id);

      if (item) {
        return item;
      }
    }

    return undefined;
  }

  private async queryReportItem(
    id: string
  ): Promise<Item | undefined> {
    const result = await db.send(
      new QueryCommand({
        TableName: this.reportsTable,
        IndexName: "ByReportId",
        KeyConditionExpression: "reportId = :id",
        ExpressionAttributeValues: {
          ":id": id,
        },
        Limit: 1,
      })
    );

    const indexed = result.Items?.[0];

    if (!indexed) return undefined;

    const current = await db.send(
      new GetCommand({
        TableName: this.reportsTable,
        Key: {
          machineId: indexed.machineId,
          reportKey: indexed.reportKey,
        },
        ConsistentRead: true,
      })
    );

    return current.Item;
  }

  async getReport(
    id: string
  ): Promise<StoredReport | undefined> {
    const item = await this.findReportItem(id);

    if (!item || !item.machineCode) {
      return undefined;
    }

    return toReport(item);
  }

  async createReportWithRateLimit(
    report: StoredReport,
    ip: string,
    secret: string
  ): Promise<void> {
    const machine = await this.findMachineItem(
      report.machineCode
    );

    if (!machine) {
      throw new Error("Machine not found");
    }

    await writeReportTransaction(
      report,
      machine.machineId,
      ip,
      secret,
      machine.roomId
    );
  }

  async createReport(
    _report: StoredReport
  ): Promise<void> {
    throw new Error(
      "DynamoDB reports must use createReportWithRateLimit"
    );
  }

  async undoReport(
    report: StoredReport,
    undoneAt: string
  ): Promise<void> {
    const item = await this.findReportItem(report.id);

    if (!item) {
      throw new Error("Report not found");
    }

    if (item.undoneAt) return;

    const machine = await this.findMachineItem(
      report.machineCode
    );

    if (!machine) {
      throw new Error("Machine not found");
    }

    try {
      await db.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.reportsTable,
                Key: {
                  machineId: item.machineId,
                  reportKey: item.reportKey,
                },
                UpdateExpression:
                  "SET undoneAt = :time",
                ConditionExpression:
                  "attribute_exists(reportKey) AND attribute_not_exists(undoneAt) AND deviceHash = :device",
                ExpressionAttributeValues: {
                  ":time": undoneAt,
                  ":device": report.deviceHash,
                },
              },
            },
            {
              Update: {
                TableName: this.machinesTable,
                Key: {
                  roomId: machine.roomId,
                  machineId: machine.machineId,
                },
                UpdateExpression:
                  "ADD reportVersion :one",
                ConditionExpression:
                  "attribute_exists(machineId)",
                ExpressionAttributeValues: {
                  ":one": 1,
                },
              },
            },
          ],
        })
      );
    } catch (error) {
      const e = error as { name?: string };

      if (e.name === "TransactionCanceledException") {
        const current = await this.findReportItem(
          report.id
        );

        if (
          current?.undoneAt &&
          current.deviceHash === report.deviceHash
        ) {
          return;
        }
      }

      throw error;
    }
  }

  async refreshMachineStatus(
    code: string
  ): Promise<Machine> {
    const maxAttempts = 5;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const item = await this.findMachineItem(code);

      if (!item) {
        throw new Error("Machine not found");
      }

      const version = item.reportVersion ?? 0;
      const reports = await this.listReports(code);
      const computedAt = Date.now();

      const updated: Machine = {
        ...toMachine(item),
        ...computeStatus(reports, computedAt),
      };

      try {
        await db.send(
          new UpdateCommand({
            TableName: this.machinesTable,
            Key: {
              roomId: item.roomId,
              machineId: item.machineId,
            },
            UpdateExpression:
              "SET #status = :status, #reason = :reason, lastReportAt = :lastReportAt, statusComputedAt = :computedAt",
            ConditionExpression:
              "attribute_exists(machineId) AND " +
              "(reportVersion = :version OR " +
              "(attribute_not_exists(reportVersion) AND :version = :zero)) AND " +
              "(attribute_not_exists(statusComputedAt) OR statusComputedAt <= :computedAt)",
            ExpressionAttributeNames: {
              "#status": "status",
              "#reason": "reason",
            },
            ExpressionAttributeValues: {
              ":status": updated.status,
              ":reason": updated.reason,
              ":lastReportAt": updated.lastReportAt,
              ":version": version,
              ":zero": 0,
              ":computedAt": computedAt,
            },
          })
        );

        return updated;
      } catch (error) {
        const e = error as { name?: string };

        if (
          e.name !== "ConditionalCheckFailedException"
        ) {
          throw error;
        }

        if (attempt < maxAttempts - 1) {
          await new Promise<void>(resolve =>
            setTimeout(resolve, 20 * (attempt + 1))
          );
        }
      }
    }

    // Do not overwrite newer state after repeated conflicts.
    // The report has already been committed.
    const current = await this.getMachine(code);

    if (!current) {
      throw new Error("Machine not found");
    }

    const reports = await this.listReports(code);

    return {
      ...current,
      ...computeStatus(reports, Date.now()),
    };
  }

  async saveMachine(
    machine: Machine
  ): Promise<void> {
    await this.refreshMachineStatus(machine.code);
  }
}
