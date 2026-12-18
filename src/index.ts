#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { runOAuthFlow } from "./auth/oauth.js";
import { loadConfig } from "./config.js";
import { createMonzoMcpServer } from "./server.js";

function printHelp(): void {
  console.error(`monzo-mcp - TypeScript MCP server for the Monzo Bank REST API

Usage:
  monzo-mcp [--read-only]    Start the MCP server over stdio
  monzo-mcp auth             Run the interactive Monzo OAuth 2.0 login flow
  monzo-mcp --help           Show this help message

Environment variables:
  MONZO_CLIENT_ID            OAuth client ID (required for OAuth / token refresh)
  MONZO_CLIENT_SECRET        OAuth client secret (required for OAuth / token refresh)
  MONZO_REDIRECT_URI         OAuth redirect URI (default: http://127.0.0.1:43210/callback)
  MONZO_TOKEN_PATH           Path to stored tokens (default: ~/.config/monzo-mcp/tokens.json)
  MONZO_ACCESS_TOKEN         Static Bearer token fallback (skips OAuth & refresh)
  MONZO_ACCOUNT_ID           Optional default Monzo account ID
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }

  const config = loadConfig();

  if (args[0] === "auth") {
    await runOAuthFlow(config);
    return;
  }

  const readOnly = args.includes("--read-only");
  const server = createMonzoMcpServer({ config, readOnly });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(
    `monzo-mcp server running on stdio (${readOnly ? "read-only" : "read-write"} mode)`
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
