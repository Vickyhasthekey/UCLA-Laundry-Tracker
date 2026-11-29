import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
} from "vitest";

import type {
  APIGatewayProxyEventV2,
  Context,
} from "aws-lambda";

const { api, secret } = vi.hoisted(() => ({
  api: vi.fn(),
  secret: vi.fn(),
}));

vi.mock("../src/handlers/api", () => ({
  handleApi: api,
}));

vi.mock("../src/db/dynamodb", () => ({
  DynamoStorage: class {},
}));

vi.mock("../src/lib/secrets", () => ({
  getDeviceHashSecret: secret,
}));

import { handler } from "../src/handlers/lambda";

function request(
  method = "GET",
  path = "/health",
  body?: string,
  isBase64Encoded = false
) {
  const event = {
    rawPath: path,
    headers: {
      "X-Device-Id": "test-device",
    },
    requestContext: {
      http: {
        method,
        sourceIp: "192.0.2.1",
      },
    },
    body,
    isBase64Encoded,
  } as APIGatewayProxyEventV2;

  return handler(
    event,
    {} as Context,
    () => {}
  );
}

describe("Lambda handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    secret.mockResolvedValue("test-secret");

    api.mockResolvedValue({
      statusCode: 200,
      body: { ok: true },
    });
  });

  it("returns health without accessing AWS", async () => {
    expect(await request()).toMatchObject({
      statusCode: 200,
      body: '{"status":"ok"}',
    });

    expect(api).not.toHaveBeenCalled();
    expect(secret).not.toHaveBeenCalled();
  });

  it("forwards GET requests without loading secrets", async () => {
    await request("GET", "/rooms");

    expect(api).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "GET",
        path: "/rooms",
      }),
      "",
      expect.anything(),
      expect.anything()
    );

    expect(secret).not.toHaveBeenCalled();
  });

  it("loads secret and forwards POST requests", async () => {
    await request(
      "POST",
      "/machines/rw15/reports",
      '{"outcome":"worked_fine"}'
    );

    expect(secret).toHaveBeenCalledTimes(1);

    expect(api).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        deviceId: "test-device",
        ip: "192.0.2.1",
        body: { outcome: "worked_fine" },
      }),
      "test-secret",
      expect.anything(),
      expect.anything()
    );
  });

  it("loads secret for DELETE requests", async () => {
    await request("DELETE", "/reports/test-id");

    expect(secret).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid JSON", async () => {
    expect(
      await request("POST", "/test", "{invalid")
    ).toMatchObject({
      statusCode: 400,
    });

    expect(api).not.toHaveBeenCalled();
  });

  it("rejects oversized request bodies", async () => {
    expect(
      await request(
        "POST",
        "/test",
        "x".repeat(16385)
      )
    ).toMatchObject({
      statusCode: 413,
    });
  });

  it("decodes base64 request bodies", async () => {
    const body = Buffer.from(
      '{"outcome":"problem"}'
    ).toString("base64");

    await request("POST", "/test", body, true);

    expect(api.mock.calls[0][0].body).toEqual({
      outcome: "problem",
    });
  });

  it("preserves API response status", async () => {
    api.mockResolvedValue({
      statusCode: 429,
      body: { error: "Rate limited" },
    });

    expect(
      await request("POST", "/test", "{}")
    ).toMatchObject({
      statusCode: 429,
    });
  });
});
