import { createHmac } from "node:crypto";
import { ApiError } from "./errors";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateDeviceId(
  deviceId: unknown
): string {
  if (
    typeof deviceId !== "string" ||
    !UUID_PATTERN.test(deviceId)
  ) {
    throw new ApiError(
      400,
      "INVALID_DEVICE_ID",
      "A valid X-Device-Id UUID is required"
    );
  }

  return deviceId.toLowerCase();
}

export function hashDeviceId(
  deviceId: string,
  secret: string
): string {
  const normalized = validateDeviceId(deviceId);

  if (!secret) {
    throw new Error("Device hash secret is missing");
  }

  return createHmac("sha256", secret)
    .update("device:" + normalized)
    .digest("hex");
}
