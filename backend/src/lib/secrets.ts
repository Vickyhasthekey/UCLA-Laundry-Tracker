import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";

import { requiredEnv } from "../db/client";

const client = new SecretsManagerClient({});

let cachedSecret: Promise<string> | undefined;

export function getDeviceHashSecret(): Promise<string> {
  if (!cachedSecret) {
    cachedSecret = loadSecret().catch(error => {
      cachedSecret = undefined;
      throw error;
    });
  }

  return cachedSecret;
}

async function loadSecret(): Promise<string> {
  const result = await client.send(
    new GetSecretValueCommand({
      SecretId: requiredEnv("DEVICE_HASH_SECRET_ARN"),
    })
  );

  if (!result.SecretString) {
    throw new Error("Device hash secret is missing");
  }

  return result.SecretString;
}
