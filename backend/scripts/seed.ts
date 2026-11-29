import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PutCommand } from "@aws-sdk/lib-dynamodb";

import { db, requiredEnv } from "../src/db/client";
import type { Room, Machine } from "../src/types";

const apply = process.argv.includes("--apply");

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
