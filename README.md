# monzo-mcp

A TypeScript [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server for the [Monzo Bank REST API](https://docs.monzo.com/#introduction) — no Python required.

## Features

- **Accounts & Balances:** `whoami`, `list_accounts`, `get_balance`
- **Savings Pots:** `list_pots`, `deposit_to_pot`, `withdraw_from_pot`
- **Transactions:** `list_transactions` (with date, merchant, and category filtering), `get_transaction`, `annotate_transaction`
- **OAuth 2.0 + Auto-Refresh:** Interactive `monzo-mcp auth` CLI with single-flight token refresh (prevents concurrent calls from invalidating each other's tokens)
- **Static Token Fallback:** Works out of the box with `MONZO_ACCESS_TOKEN` from the Monzo Developer Playground
- **Read-Only Mode:** Pass `--read-only` to disable all mutating tools (`deposit_to_pot`, `withdraw_from_pot`, `annotate_transaction`)

## Prerequisites

- Node.js 20+

## Installation & Build

```bash
npm install
npm run build
```

## Authentication

### Option A: OAuth 2.0 with Automatic Refresh (Recommended)

1. Go to the [Monzo Developer Portal](https://developers.monzo.com/) and create a new OAuth client:
   - **Confidentiality:** `Confidential` (required for refresh tokens)
   - **Redirect URL:** `http://127.0.0.1:43210/callback`
2. Export your client credentials and run the login flow:

```bash
export MONZO_CLIENT_ID="oauth2client_..."
export MONZO_CLIENT_SECRET="mnzconf...."
npm run auth
```

3. Complete the login in your browser, then approve the **"Allow access to your data"** push notification in the Monzo mobile app (Strong Customer Authentication).
4. Tokens are saved to `~/.config/monzo-mcp/tokens.json` (mode `0600`) and refreshed automatically.

### Option B: Static Access Token (Quick Start)

Copy a short-lived access token from the [Monzo API Playground](https://developers.monzo.com/) and pass it as `MONZO_ACCESS_TOKEN`. Note that Playground tokens cannot be auto-refreshed when they expire.

## MCP Client Configuration

Example for Claude Desktop, Cursor, or any `stdio` MCP client using `npx`:

```json
{
  "mcpServers": {
    "monzo": {
      "command": "npx",
      "args": ["-y", "/absolute/path/to/monzo-mcp"],
      "env": {
        "MONZO_CLIENT_ID": "oauth2client_...",
        "MONZO_CLIENT_SECRET": "mnzconf...."
      }
    }
  }
}
```

If you push this repo to GitHub or publish it to npm, replace the local path with `github:<user>/<repo>` or `<package-name>` (the `prepare` script automatically compiles TypeScript on install).

To run in read-only mode, add `"--read-only"` to `args`:

```json
"args": ["-y", "/absolute/path/to/monzo-mcp", "--read-only"]
```

## Development

```bash
npm run typecheck
npm test
npm run build
```
