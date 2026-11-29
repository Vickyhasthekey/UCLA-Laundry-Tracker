import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PutCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import {
  STSClient,
  GetCallerIdentityCommand,
} from "@aws-sdk/client-sts";

import { db, requiredEnv } from "../src/db/client";
import type { Room, Machine } from "../src/types";

const apply = process.argv.includes("--apply");
const confirmDemo = process.argv.includes("--confirm-demo");

const dataDir = resolve(__dirname, "../../data");

function readJson<T>(filename: string): T {
  return JSON.parse(
    readFileSync(resolve(dataDir, filename), "utf8")
  ) as T;
}

async function insertIfMissing(
  table: string,
  item: Record<string, unknown>,
  key: string
) {
  try {
    await db.send(
      new PutCommand({
        TableName: table,
        Item: item,
        ConditionExpression: "attribute_not_exists(#key)",
        ExpressionAttributeNames: {
          "#key": key,
        },
      })
    );

    console.log("Inserted:", item.code ?? item.roomId);
  } catch (error) {
    if (
      (error as { name?: string }).name ===
      "ConditionalCheckFailedException"
    ) {
      console.log("Skipped existing:", item.code ?? item.roomId);
      return;
    }

    throw error;
  }
}

async function verifyAwsTarget() {
  if (!confirmDemo) {
    throw new Error("Demo writes require --confirm-demo");
  }

  const expectedAccount = requiredEnv("SEED_AWS_ACCOUNT_ID");
  const expectedRegion = requiredEnv("SEED_AWS_REGION");
  const actualRegion = await db.config.region();

  if (actualRegion !== expectedRegion) {
    throw new Error("AWS region does not match seed target");
  }

  const sts = new STSClient({ region: actualRegion });
  const identity = await sts.send(
    new GetCallerIdentityCommand({})
  );

  if (identity.Account !== expectedAccount) {
    throw new Error("AWS account does not match seed target");
  }

  console.log("AWS account and region verified.");
}

async function verifyMachineCodes(
  table: string,
  machines: Array<{
    code: string;
    roomId: string;
    machineId: string;
  }>
) {
  const expected = new Map(
    machines.map(machine => [machine.code, machine])
  );

  let cursor: Record<string, any> | undefined;

  do {
    const result = await db.send(
      new ScanCommand({
        TableName: table,
        ConsistentRead: true,
        ExclusiveStartKey: cursor,
        ProjectionExpression: "#code, roomId, machineId",
        ExpressionAttributeNames: {
          "#code": "code",
        },
      })
    );

    for (const item of result.Items ?? []) {
      const machine = expected.get(item.code);

      if (
        machine &&
        (
          machine.roomId !== item.roomId ||
          machine.machineId !== item.machineId
        )
      ) {
        throw new Error(
          `Existing machine code conflict: ${item.code}`
        );
      }
    }

    cursor = result.LastEvaluatedKey;
  } while (cursor);

  console.log("Machine code preflight check passed.");
}

async function main() {
  const rooms = readJson<Room[]>("rooms.json");
  const machines = readJson<Machine[]>("machines.json");

  if (!Array.isArray(rooms) || !Array.isArray(machines)) {
    throw new Error("Seed files must contain arrays");
  }

  const roomIds = new Set<string>();
  const codes = new Set<string>();

  for (const room of rooms) {
    if (!room.roomId || !room.hall || !room.name) {
      throw new Error("Invalid room data");
    }

    if (roomIds.has(room.roomId)) {
      throw new Error(`Duplicate room: ${room.roomId}`);
    }

    roomIds.add(room.roomId);
  }

  for (const machine of machines) {
    if (!roomIds.has(machine.roomId)) {
      throw new Error(`Unknown room: ${machine.roomId}`);
    }

    if (!machine.code || !machine.label) {
      throw new Error("Invalid machine data");
    }

    if (!["washer", "dryer"].includes(machine.type)) {
      throw new Error(`Invalid machine type: ${machine.type}`);
    }

    if (codes.has(machine.code)) {
      throw new Error(`Duplicate machine code: ${machine.code}`);
    }

    codes.add(machine.code);
  }

  const roomItems = rooms.map(room => ({
    ...room,
    residenceHall: room.hall,
    dataMode: "demo",
  }));

  const machineItems = machines.map(machine => ({
    ...machine,
    machineId: `${machine.roomId}:${machine.code}`,
    status: "unknown",
    reason: "No recent reports",
    lastReportAt: null,
    reportVersion: 0,
    dataMode: "demo",
  }));

  console.log("Mode:", apply ? "APPLY" : "DRY RUN");
  console.log("Rooms:", roomItems.length);
  console.log("Machines:", machineItems.length);
  console.log("Reports: skipped");

  if (!apply) {
    console.log(JSON.stringify({
      rooms: roomItems,
      machines: machineItems,
    }, null, 2));

    console.log("Dry run complete. No AWS writes.");
    return;
  }

  const roomsTable = requiredEnv("ROOMS_TABLE");
  const machinesTable = requiredEnv("MACHINES_TABLE");

  await verifyAwsTarget();
  await verifyMachineCodes(machinesTable, machineItems);


  for (const room of roomItems) {
    await insertIfMissing(roomsTable, room, "roomId");
  }

  for (const machine of machineItems) {
    await insertIfMissing(
      machinesTable,
      machine,
      "machineId"
    );
  }

  console.log("Seed complete.");
}

main().catch(error => {
  console.error("Seed failed:", error);
  process.exitCode = 1;
});
