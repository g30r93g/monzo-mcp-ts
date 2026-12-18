import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { MonzoConfig } from "../config.js";
import {
  formatTransactionDetail,
  formatTransactionSummary,
} from "../formatters.js";
import type { MonzoClient } from "../monzo/client.js";
import { errorResult, jsonResult, resolveAccountId } from "./helpers.js";

export function registerTransactionTools(
  server: McpServer,
  client: MonzoClient,
  config: MonzoConfig,
  options: { readOnly: boolean }
): void {
  server.registerTool(
    "list_transactions",
    {
      title: "List Transactions",
      description:
        "List transactions for a Monzo account with optional date range, limit, merchant, and category filters. " +
        "Note: Monzo restricts queries to the last 90 days after the first 5 minutes following OAuth approval.",
      inputSchema: {
        account_id: z
          .string()
          .optional()
          .describe(
            "Monzo account ID. If omitted, uses MONZO_ACCOUNT_ID or your personal retail account."
          ),
        since: z
          .string()
          .optional()
          .describe(
            "RFC 3339 timestamp (e.g. '2026-11-01T00:00:00Z') or a transaction ID to paginate from."
          ),
        before: z
          .string()
          .optional()
          .describe(
            "RFC 3339 timestamp (e.g. '2026-12-01T00:00:00Z') to fetch transactions before."
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .default(50)
          .describe("Maximum number of transactions to return (1-100, default: 50)."),
        merchant: z
          .string()
          .optional()
          .describe(
            "Optional case-insensitive substring filter on merchant name or description."
          ),
        category: z
          .string()
          .optional()
          .describe(
            "Optional exact category filter (e.g. 'groceries', 'eating_out', 'transport', 'bills')."
          ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ account_id, since, before, limit, merchant, category }) => {
      try {
        const resolvedAccountId = await resolveAccountId(
          client,
          config,
          account_id
        );
        const transactions = await client.listTransactions({
          accountId: resolvedAccountId,
          since,
          before,
          limit,
          expandMerchant: true,
        });

        let formatted = transactions.map(formatTransactionSummary);

        if (merchant) {
          const needle = merchant.toLowerCase();
          formatted = formatted.filter(
            (tx) =>
              tx.merchant.toLowerCase().includes(needle) ||
              tx.description.toLowerCase().includes(needle)
          );
        }

        if (category) {
          const target = category.toLowerCase();
          formatted = formatted.filter(
            (tx) => tx.category.toLowerCase() === target
          );
        }

        return jsonResult({
          account_id: resolvedAccountId,
          count: formatted.length,
          transactions: formatted,
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "get_transaction",
    {
      title: "Get Transaction Details",
      description:
        "Retrieve full details for a single Monzo transaction, including expanded merchant info and metadata.",
      inputSchema: {
        transaction_id: z
          .string()
          .min(1)
          .describe("Monzo transaction ID (e.g. 'tx_...')."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ transaction_id }) => {
      try {
        const tx = await client.getTransaction(transaction_id, true);
        return jsonResult(formatTransactionDetail(tx));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  if (options.readOnly) {
    return;
  }

  server.registerTool(
    "annotate_transaction",
    {
      title: "Annotate Transaction",
      description:
        "Add or update notes and/or custom metadata key-value pairs on a Monzo transaction. Pass an empty string for a key to remove it.",
      inputSchema: {
        transaction_id: z
          .string()
          .min(1)
          .describe("Monzo transaction ID (e.g. 'tx_...')."),
        notes: z
          .string()
          .optional()
          .describe("Updated note text for the transaction."),
        metadata: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            "Custom metadata key-value pairs to set on the transaction (empty string deletes a key)."
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ transaction_id, notes, metadata }) => {
      try {
        if (notes === undefined && (!metadata || Object.keys(metadata).length === 0)) {
          throw new Error(
            "Provide at least one of 'notes' or 'metadata' to annotate the transaction."
          );
        }
        const updated = await client.annotateTransaction(transaction_id, {
          notes,
          metadata,
        });
        return jsonResult(formatTransactionDetail(updated));
      } catch (error) {
        return errorResult(error);
      }
    }
  );
}
