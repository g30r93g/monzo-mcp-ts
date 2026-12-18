import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { MonzoConfig } from "../config.js";
import {
  formatMinorUnits,
  formatPot,
  majorToMinorUnits,
} from "../formatters.js";
import type { MonzoClient } from "../monzo/client.js";
import { errorResult, jsonResult, resolveAccountId } from "./helpers.js";

export function registerPotTools(
  server: McpServer,
  client: MonzoClient,
  config: MonzoConfig,
  options: { readOnly: boolean }
): void {
  server.registerTool(
    "list_pots",
    {
      title: "List Monzo Pots",
      description:
        "List savings pots associated with a Monzo account, including their balances and goals.",
      inputSchema: {
        account_id: z
          .string()
          .optional()
          .describe(
            "Monzo account ID. If omitted, uses MONZO_ACCOUNT_ID or your personal retail account."
          ),
        include_deleted: z
          .boolean()
          .optional()
          .default(false)
          .describe("Whether to include deleted pots (default: false)."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ account_id, include_deleted }) => {
      try {
        const resolvedAccountId = await resolveAccountId(
          client,
          config,
          account_id
        );
        const pots = await client.listPots(resolvedAccountId);
        const filtered = include_deleted
          ? pots
          : pots.filter((p) => !p.deleted);
        return jsonResult({
          account_id: resolvedAccountId,
          count: filtered.length,
          pots: filtered.map(formatPot),
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  if (options.readOnly) {
    return;
  }

  server.registerTool(
    "deposit_to_pot",
    {
      title: "Deposit to Pot",
      description:
        "Move money from a Monzo account into a savings pot. Specify the amount in major currency units (e.g. 25.50 for £25.50).",
      inputSchema: {
        pot_id: z.string().min(1).describe("Target pot ID (e.g. 'pot_...')."),
        amount: z
          .number()
          .positive()
          .describe(
            "Amount to deposit in major currency units (e.g. 10.50 for £10.50)."
          ),
        account_id: z
          .string()
          .optional()
          .describe(
            "Source account ID. If omitted, uses MONZO_ACCOUNT_ID or your personal retail account."
          ),
        currency: z
          .string()
          .optional()
          .default("GBP")
          .describe("ISO currency code (default: 'GBP')."),
        dedupe_id: z
          .string()
          .optional()
          .describe(
            "Optional unique idempotency key. If omitted, a random UUID is generated."
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ pot_id, amount, account_id, currency, dedupe_id }) => {
      try {
        const resolvedAccountId = await resolveAccountId(
          client,
          config,
          account_id
        );
        const amountMinor = majorToMinorUnits(amount, currency);
        const updatedPot = await client.depositToPot(
          pot_id,
          resolvedAccountId,
          amountMinor,
          dedupe_id
        );
        return jsonResult({
          action: "deposit_to_pot",
          source_account_id: resolvedAccountId,
          deposited_formatted: formatMinorUnits(
            amountMinor,
            updatedPot.currency || currency
          ),
          deposited_minor_units: amountMinor,
          pot: formatPot(updatedPot),
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "withdraw_from_pot",
    {
      title: "Withdraw from Pot",
      description:
        "Move money from a Monzo savings pot back into a Monzo account. Specify the amount in major currency units (e.g. 25.50 for £25.50).",
      inputSchema: {
        pot_id: z.string().min(1).describe("Source pot ID (e.g. 'pot_...')."),
        amount: z
          .number()
          .positive()
          .describe(
            "Amount to withdraw in major currency units (e.g. 10.50 for £10.50)."
          ),
        account_id: z
          .string()
          .optional()
          .describe(
            "Destination account ID. If omitted, uses MONZO_ACCOUNT_ID or your personal retail account."
          ),
        currency: z
          .string()
          .optional()
          .default("GBP")
          .describe("ISO currency code (default: 'GBP')."),
        dedupe_id: z
          .string()
          .optional()
          .describe(
            "Optional unique idempotency key. If omitted, a random UUID is generated."
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ pot_id, amount, account_id, currency, dedupe_id }) => {
      try {
        const resolvedAccountId = await resolveAccountId(
          client,
          config,
          account_id
        );
        const amountMinor = majorToMinorUnits(amount, currency);
        const updatedPot = await client.withdrawFromPot(
          pot_id,
          resolvedAccountId,
          amountMinor,
          dedupe_id
        );
        return jsonResult({
          action: "withdraw_from_pot",
          destination_account_id: resolvedAccountId,
          withdrawn_formatted: formatMinorUnits(
            amountMinor,
            updatedPot.currency || currency
          ),
          withdrawn_minor_units: amountMinor,
          pot: formatPot(updatedPot),
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );
}
