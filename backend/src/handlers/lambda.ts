import type {
  APIGatewayProxyHandlerV2,
} from "aws-lambda";

import { handleApi } from "./api";
import { DynamoStorage } from "../db/dynamodb";
import { getDeviceHashSecret } from "../lib/secrets";
import type { RateLimiter } from "../lib/rateLimiter";

let storage: DynamoStorage | undefined;

const cloudRateLimiter: RateLimiter = {
  consume() {
    throw new Error(
      "Cloud reports must use atomic transactions"
    );
  },
};

function response(statusCode: number, body: unknown) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify(body),
  };
}

export const handler: APIGatewayProxyHandlerV2 =
  async event => {
    try {
      const method = event.requestContext.http.method;
      const path = event.rawPath;

      if (method === "GET" && path === "/health") {
        return response(200, { status: "ok" });
      }

      const headers = Object.fromEntries(
        Object.entries(event.headers ?? {}).map(
          ([key, value]) => [key.toLowerCase(), value]
        )
      );

      let body: unknown;

      if (event.body) {
        const raw = event.isBase64Encoded
          ? Buffer.from(event.body, "base64").toString("utf8")
          : event.body;

        if (Buffer.byteLength(raw, "utf8") > 16384) {
          return response(413, {
            error: {
              code: "PAYLOAD_TOO_LARGE",
              message: "Request body is too large",
            },
          });
        }

        try {
          body = JSON.parse(raw);
        } catch {
          return response(400, {
            error: {
              code: "INVALID_JSON",
              message: "Invalid JSON body",
            },
          });
        }
      }

      storage ??= new DynamoStorage();

      const secret =
        method === "POST" || method === "DELETE"
          ? await getDeviceHashSecret()
          : "";

      const result = await handleApi(
        {
          method,
          path,
          body,
          deviceId: headers["x-device-id"],
          ip: event.requestContext.http.sourceIp,
        },
        secret,
        storage,
        cloudRateLimiter
      );

      return response(
        result.statusCode,
        result.body
      );
    } catch (error) {
      console.error(
        "Lambda request failed",
        error instanceof Error ? error.name : "UnknownError"
      );

      return response(500, {
        error: {
          code: "INTERNAL_ERROR",
          message: "Internal server error",
        },
      });
    }
  };
