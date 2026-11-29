import { createHmac } from "node:crypto";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { db, requiredEnv } from "./client";
import { RATE_LIMITS } from "../lib/constants";
import { ApiError } from "../lib/errors";
import type { StoredReport } from "../types";

export async function writeReportTransaction(
  report: StoredReport,
  machineId: string,
  ip: string,
  secret: string,
  roomId: string
): Promise<void> {
  const rateTable = requiredEnv("RATE_LIMIT_TABLE");
  const reportsTable = requiredEnv("REPORTS_TABLE");

  const now = Math.floor(
    Date.parse(report.createdAt) / 1000
  );

  const day = Math.floor(now / 86400);
  const dayExpiry = (day + 1) * 86400;

  if (!ip || !secret) {
    throw new Error("Missing IP or hashing secret");
  }

  const ipHash = createHmac("sha256", secret)
    .update("ip:" + ip)
    .digest("hex");

  const dailyCounter = (
    bucketKey: string,
    maximum: number
  ) => ({
    Update: {
      TableName: rateTable,
      Key: { bucketKey },
      UpdateExpression:
        "SET expiresAt = :expiry ADD #count :one",
      ConditionExpression:
        "attribute_not_exists(#count) OR #count < :maximum",
      ExpressionAttributeNames: {
        "#count": "count",
      },
      ExpressionAttributeValues: {
        ":expiry": dayExpiry,
        ":one": 1,
        ":maximum": maximum,
      },
    },
  });

  try {
    await db.send(
      new TransactWriteCommand({
        ClientRequestToken: report.id,
        TransactItems: [
          {
            Put: {
              TableName: rateTable,
              Item: {
                bucketKey:
                  `machine:${report.deviceHash}:${machineId}`,
                expiresAt:
                  now + RATE_LIMITS.machineCooldownSeconds,
              },
              ConditionExpression:
                "attribute_not_exists(bucketKey) OR expiresAt <= :now",
              ExpressionAttributeValues: {
                ":now": now,
              },
            },
          },

          dailyCounter(
            `device:${report.deviceHash}:${day}`,
            RATE_LIMITS.deviceDailyLimit
          ),

          dailyCounter(
            `ip:${ipHash}:${day}`,
            RATE_LIMITS.ipDailyLimit
          ),

          {
            Put: {
              TableName: reportsTable,
              Item: {
                machineId,
                reportKey:
                  `${report.createdAt}#${report.id}`,
                reportId: report.id,
                machineCode: report.machineCode,
                outcome: report.outcome,
                setting: report.setting,
                symptom: report.symptom,
                deviceHash: report.deviceHash,
                createdAt: report.createdAt,
              },
              ConditionExpression:
                "attribute_not_exists(reportKey)",
            },
          },
          {
            Update: {
              TableName: requiredEnv("MACHINES_TABLE"),
              Key: {
                roomId,
                machineId,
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
    const e = error as {
      name?: string;
      CancellationReasons?: { Code?: string }[];
    };

    if (e.name === "TransactionCanceledException") {
      const reasons = e.CancellationReasons ?? [];

      const messages = [
        "Please wait 3 minutes before reporting this machine again",
        "Daily device report limit reached",
        "Daily IP report limit reached",
      ];

      for (let i = 0; i < messages.length; i++) {
        if (reasons[i]?.Code === "ConditionalCheckFailed") {
          throw new ApiError(
            429,
            "RATE_LIMIT_EXCEEDED",
            messages[i]
          );
        }
      }
    }

    throw error;
  }
}
