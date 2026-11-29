export interface RateLimiter {
  consume(
    deviceHash: string,
    machineCode: string,
    ip: string,
    now?: number
  ): void | Promise<void>;
}
