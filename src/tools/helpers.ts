import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { MonzoConfig } from "../config.js";
import type { MonzoClient } from "../monzo/client.js";

export function jsonResult(data: unknown): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export function errorResult(error: unknown): CallToolResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: `Error: ${message}`,
      },
    ],
  };
}

export async function resolveAccountId(
  client: MonzoClient,
  config: MonzoConfig,
  explicitAccountId?: string
): Promise<string> {
  if (explicitAccountId) {
    return explicitAccountId;
  }
  if (config.defaultAccountId) {
    return config.defaultAccountId;
  }

  const accounts = await client.listAccounts();
  const openAccounts = accounts.filter((a) => !a.closed);

  if (openAccounts.length === 1 && openAccounts[0]) {
    return openAccounts[0].id;
  }

  const retailAccounts = openAccounts.filter((a) => a.type === "uk_retail");
  if (retailAccounts.length === 1 && retailAccounts[0]) {
    return retailAccounts[0].id;
  }

  if (openAccounts.length === 0) {
    throw new Error("No open Monzo accounts were found for this user.");
  }

  const summary = openAccounts
    .map((a) => `${a.id} (${a.type}: ${a.description})`)
    .join(", ");
  throw new Error(
    `Multiple open Monzo accounts found (${summary}). Please specify account_id or set MONZO_ACCOUNT_ID.`
  );
}
