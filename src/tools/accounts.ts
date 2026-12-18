import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { MonzoConfig } from "../config.js";
import { formatAccount, formatBalance } from "../formatters.js";
import type { MonzoClient } from "../monzo/client.js";
import { errorResult, jsonResult, resolveAccountId } from "./helpers.js";

export function registerAccountTools(
  server: McpServer,
  client: MonzoClient,
  config: MonzoConfig
): void {
  server.registerTool(
    "whoami",
    {
      title: "Monzo Auth Status",
      description:
        "Verify Monzo API authentication and return the authenticated user ID and client ID.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => {
      try {
        const info = await client.whoAmI();
        return jsonResult(info);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "list_accounts",
    {
      title: "List Monzo Accounts",
      description:
        "List the user's Monzo accounts (e.g. personal uk_retail, joint uk_retail_joint, Flex, rewards).",
      inputSchema: {
        account_type: z
          .string()
          .optional()
          .describe(
            "Optional Monzo account type filter (e.g. 'uk_retail', 'uk_retail_joint', 'uk_prepaid')."
          ),
        include_closed: z
          .boolean()
          .optional()
          .default(false)
          .describe("Whether to include closed accounts (default: false)."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ account_type, include_closed }) => {
      try {
        const accounts = await client.listAccounts(account_type);
        const filtered = include_closed
          ? accounts
          : accounts.filter((a) => !a.closed);
        return jsonResult({
          count: filtered.length,
          accounts: filtered.map(formatAccount),
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "get_balance",
    {
      title: "Get Account Balance",
      description:
        "Get the current balance, total balance (including pots), currency, and amount spent today for a Monzo account.",
      inputSchema: {
        account_id: z
          .string()
          .optional()
          .describe(
            "Monzo account ID (e.g. 'acc_...'). If omitted, uses MONZO_ACCOUNT_ID or your personal retail account."
          ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ account_id }) => {
      try {
        const resolvedAccountId = await resolveAccountId(
          client,
          config,
          account_id
        );
        const balance = await client.getBalance(resolvedAccountId);
        return jsonResult(formatBalance(balance, resolvedAccountId));
      } catch (error) {
        return errorResult(error);
      }
    }
  );
}
