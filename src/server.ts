import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { MonzoConfig } from "./config.js";
import { TokenProvider } from "./auth/token-store.js";
import { MonzoClient } from "./monzo/client.js";
import { registerAccountTools } from "./tools/accounts.js";
import { registerPotTools } from "./tools/pots.js";
import { registerTransactionTools } from "./tools/transactions.js";

export interface CreateServerOptions {
  config: MonzoConfig;
  readOnly?: boolean;
  client?: MonzoClient;
}

export function createMonzoMcpServer(options: CreateServerOptions): McpServer {
  const readOnly = options.readOnly ?? false;
  const tokenProvider = new TokenProvider({ config: options.config });
  const client =
    options.client ??
    new MonzoClient({
      apiBaseUrl: options.config.apiBaseUrl,
      tokenProvider,
    });

  const server = new McpServer({
    name: "monzo-mcp",
    version: "0.1.0",
  });

  registerAccountTools(server, client, options.config);
  registerPotTools(server, client, options.config, { readOnly });
  registerTransactionTools(server, client, options.config, { readOnly });

  return server;
}
