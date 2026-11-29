import { RATE_LIMITS } from "./constants";
import { ApiError } from "./errors";

export class MemoryRateLimiter {
  private cooldowns = new Map<string, number>();
  private counters = new Map<string, number>();
  private currentDay = "";

  consume(
    deviceHash: string,
    machineCode: string,
    ip: string,
    now: number = Date.now()
  ): void {
    const day = new Date(now)
      .toISOString()
      .slice(0, 10);

    if (day !== this.currentDay) {
      this.counters.clear();
      this.currentDay = day;
    }

    for (const [key, expiry] of this.cooldowns) {
      if (expiry <= now) {
        this.cooldowns.delete(key);
      }
    }

    const cooldownKey =
      deviceHash + ":" + machineCode;

    const deviceKey = "device:" + deviceHash;
    const ipKey = "ip:" + ip;

    const expiry =
      this.cooldowns.get(cooldownKey) ?? 0;

    const deviceCount =
      this.counters.get(deviceKey) ?? 0;

    const ipCount =
      this.counters.get(ipKey) ?? 0;

    if (now < expiry) {
      throw new ApiError(
        429,
        "RATE_LIMIT_EXCEEDED",
        "Please wait 3 minutes before reporting this machine again"
      );
    }

    if (deviceCount >= RATE_LIMITS.deviceDailyLimit) {
      throw new ApiError(
        429,
        "RATE_LIMIT_EXCEEDED",
        "Daily device report limit reached"
      );
    }

    if (ipCount >= RATE_LIMITS.ipDailyLimit) {
      throw new ApiError(
        429,
        "RATE_LIMIT_EXCEEDED",
        "Daily IP report limit reached"
      );
    }

    this.cooldowns.set(
      cooldownKey,
      now + RATE_LIMITS.machineCooldownSeconds * 1000
    );

    this.counters.set(deviceKey, deviceCount + 1);
    this.counters.set(ipKey, ipCount + 1);
  }
}

export const rateLimiter = new MemoryRateLimiter();
