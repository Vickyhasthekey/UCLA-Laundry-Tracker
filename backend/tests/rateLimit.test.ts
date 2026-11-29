import { describe, it, expect } from "vitest";
import { MemoryRateLimiter } from "../src/lib/rateLimit";

const NOW = Date.parse("2026-11-29T18:00:00Z");

describe("rate limiter", () => {
  it("allows the first report", () => {
    const limiter = new MemoryRateLimiter();

    expect(() =>
      limiter.consume("a", "rw15", "ip1", NOW)
    ).not.toThrow();
  });

  it("blocks repeated reports within 3 minutes", () => {
    const limiter = new MemoryRateLimiter();

    limiter.consume("a", "rw15", "ip1", NOW);

    expect(() =>
      limiter.consume("a", "rw15", "ip1", NOW + 1000)
    ).toThrow();
  });

  it("allows reports after 3 minutes", () => {
    const limiter = new MemoryRateLimiter();

    limiter.consume("a", "rw15", "ip1", NOW);

    expect(() =>
      limiter.consume("a", "rw15", "ip1", NOW + 180000)
    ).not.toThrow();
  });

  it("allows reporting different machines", () => {
    const limiter = new MemoryRateLimiter();

    limiter.consume("a", "rw15", "ip1", NOW);

    expect(() =>
      limiter.consume("a", "rw16", "ip1", NOW)
    ).not.toThrow();
  });

  it("allows different devices on the same machine", () => {
    const limiter = new MemoryRateLimiter();

    limiter.consume("a", "rw15", "ip1", NOW);

    expect(() =>
      limiter.consume("b", "rw15", "ip1", NOW)
    ).not.toThrow();
  });

  it("blocks the 31st daily device report", () => {
    const limiter = new MemoryRateLimiter();

    for (let i = 0; i < 30; i++) {
      limiter.consume("a", "machine-" + i, "ip1", NOW);
    }

    expect(() =>
      limiter.consume("a", "extra", "ip1", NOW)
    ).toThrow();
  });

  it("blocks the 301st daily IP report", () => {
    const limiter = new MemoryRateLimiter();

    for (let i = 0; i < 300; i++) {
      limiter.consume("device-" + i, "rw15", "ip1", NOW);
    }

    expect(() =>
      limiter.consume("extra-device", "rw15", "ip1", NOW)
    ).toThrow();
  });

  it("resets daily counters at UTC midnight", () => {
    const limiter = new MemoryRateLimiter();

    for (let i = 0; i < 30; i++) {
      limiter.consume("a", "machine-" + i, "ip1", NOW);
    }

    expect(() =>
      limiter.consume(
        "a",
        "extra",
        "ip1",
        NOW + 86400000
      )
    ).not.toThrow();
  });
});
