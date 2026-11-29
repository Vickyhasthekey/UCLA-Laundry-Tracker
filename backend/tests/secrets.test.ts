import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
} from "vitest";

const { send } = vi.hoisted(() => ({
  send: vi.fn(),
}));

vi.mock("@aws-sdk/client-secrets-manager", () => ({
  SecretsManagerClient: class {
    send = send;
  },

  GetSecretValueCommand: class {
    constructor(public input: unknown) {}
  },
}));

vi.mock("../src/db/client", () => ({
  requiredEnv: () => "test-secret-arn",
}));

describe("Secrets Manager", () => {
  beforeEach(() => {
    vi.resetModules();
    send.mockReset();
  });

  it("loads the secret from Secrets Manager", async () => {
    send.mockResolvedValue({
      SecretString: "test-secret",
    });

    const { getDeviceHashSecret } =
      await import("../src/lib/secrets");

    expect(
      await getDeviceHashSecret()
    ).toBe("test-secret");

    expect(send).toHaveBeenCalledTimes(1);
  });

  it("caches the secret across requests", async () => {
    send.mockResolvedValue({
      SecretString: "test-secret",
    });

    const { getDeviceHashSecret } =
      await import("../src/lib/secrets");

    await Promise.all([
      getDeviceHashSecret(),
      getDeviceHashSecret(),
      getDeviceHashSecret(),
    ]);

    expect(send).toHaveBeenCalledTimes(1);
  });

  it("rejects missing secrets", async () => {
    send.mockResolvedValue({});

    const { getDeviceHashSecret } =
      await import("../src/lib/secrets");

    await expect(
      getDeviceHashSecret()
    ).rejects.toThrow();
  });

  it("retries after a failed secret lookup", async () => {
    send
      .mockRejectedValueOnce(new Error("Unavailable"))
      .mockResolvedValueOnce({
        SecretString: "test-secret",
      });

    const { getDeviceHashSecret } =
      await import("../src/lib/secrets");

    await expect(
      getDeviceHashSecret()
    ).rejects.toThrow();

    expect(
      await getDeviceHashSecret()
    ).toBe("test-secret");

    expect(send).toHaveBeenCalledTimes(2);
  });
});
