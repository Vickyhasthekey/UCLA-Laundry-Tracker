import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { handleApi } from "./handlers/api";
import { memoryStorage } from "./db/memory";
import { rateLimiter } from "./lib/rateLimit";

const PORT = 3001;

const SECRET =
  process.env.DEVICE_HASH_SECRET ||
  randomBytes(32).toString("hex");

const server = createServer(async (req, res) => {
  res.setHeader(
    "Content-Type",
    "application/json"
  );

  res.setHeader(
    "Access-Control-Allow-Origin",
    "*"
  );

  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, DELETE, OPTIONS"
  );

  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, X-Device-Id"
  );

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    const chunks: Buffer[] = [];
    let size = 0;

    for await (const chunk of req) {
      const buffer = Buffer.from(chunk);
      size += buffer.length;

      if (size > 16384) {
        res.writeHead(413);
        res.end(JSON.stringify({
          error: {
            code: "BODY_TOO_LARGE",
            message: "Request body too large",
          },
        }));
        return;
      }

      chunks.push(buffer);
    }

    const rawBody = Buffer.concat(chunks)
      .toString("utf8");

    let body: unknown;

    try {
      body = rawBody
        ? JSON.parse(rawBody)
        : undefined;
    } catch {
      res.writeHead(400);
      res.end(JSON.stringify({
        error: {
          code: "INVALID_JSON",
          message: "Invalid JSON body",
        },
      }));
      return;
    }

    const header = req.headers["x-device-id"];

    const result = await handleApi({
      method: req.method ?? "GET",
      path: new URL(
        req.url ?? "/",
        "http://localhost"
      ).pathname,
      deviceId: typeof header === "string"
        ? header
        : undefined,
      body,
      ip: req.socket.remoteAddress ?? "local",
    }, SECRET, memoryStorage, rateLimiter);

    res.writeHead(result.statusCode);
    res.end(JSON.stringify(result.body));
  } catch {
    res.writeHead(500);
    res.end(JSON.stringify({
      error: {
        code: "INTERNAL_ERROR",
        message: "Internal server error",
      },
    }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(
    "Laundry Tracker API running at http://localhost:" +
    PORT
  );
});
