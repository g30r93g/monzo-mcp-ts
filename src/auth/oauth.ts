import crypto from "node:crypto";
import http from "node:http";
import readline from "node:readline/promises";
import { execFile } from "node:child_process";
import type { MonzoConfig } from "../config.js";
import {
  MonzoAuthError,
  TokenStore,
  tokenResponseToStored,
  type OAuthTokenResponse,
} from "./token-store.js";

function openBrowser(url: string): void {
  const platform = process.platform;
  if (platform === "darwin") {
    execFile("open", [url], () => {});
  } else if (platform === "win32") {
    execFile("cmd", ["/c", "start", "", url], () => {});
  } else {
    execFile("xdg-open", [url], () => {});
  }
}

export function buildAuthorizeUrl(config: MonzoConfig, state: string): string {
  if (!config.clientId) {
    throw new MonzoAuthError("MONZO_CLIENT_ID is required for OAuth authentication.");
  }
  const url = new URL("/", config.authBaseUrl);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  return url.toString();
}

export async function exchangeAuthorizationCode(
  config: MonzoConfig,
  code: string,
  fetchFn: typeof fetch = fetch
): Promise<OAuthTokenResponse> {
  if (!config.clientId || !config.clientSecret) {
    throw new MonzoAuthError(
      "MONZO_CLIENT_ID and MONZO_CLIENT_SECRET are required to exchange the OAuth code."
    );
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    code,
  });

  const response = await fetchFn(`${config.apiBaseUrl}/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new MonzoAuthError(
      `OAuth token exchange failed (HTTP ${response.status}): ${errorText || response.statusText}`
    );
  }

  return (await response.json()) as OAuthTokenResponse;
}

function waitForOAuthCallback(
  redirectUri: string,
  expectedState: string,
  timeoutMs: number = 5 * 60_000
): Promise<string> {
  const parsed = new URL(redirectUri);
  const host = parsed.hostname;
  const port = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;
  const callbackPath = parsed.pathname || "/";

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (!req.url) {
        res.writeHead(400, { "Content-Type": "text/plain" });
        res.end("Missing request URL");
        return;
      }

      const reqUrl = new URL(req.url, `http://${host}:${port}`);
      if (reqUrl.pathname !== callbackPath) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not found");
        return;
      }

      const error = reqUrl.searchParams.get("error");
      if (error) {
        const desc = reqUrl.searchParams.get("error_description") || error;
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<h1>Monzo Authorization Failed</h1><p>${desc}</p>`);
        cleanup();
        reject(new MonzoAuthError(`Monzo authorization failed: ${desc}`));
        return;
      }

      const state = reqUrl.searchParams.get("state");
      const code = reqUrl.searchParams.get("code");

      if (state !== expectedState) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end("<h1>Invalid OAuth state</h1><p>Please try again.</p>");
        cleanup();
        reject(new MonzoAuthError("OAuth state mismatch. Aborting for security."));
        return;
      }

      if (!code) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end("<h1>Missing authorization code</h1>");
        cleanup();
        reject(new MonzoAuthError("Callback did not include an authorization code."));
        return;
      }

      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        "<h1>Monzo Authorized</h1>" +
          "<p>Return to your terminal and approve the notification in the Monzo mobile app.</p>"
      );
      cleanup();
      resolve(code);
    });

    const timer = setTimeout(() => {
      cleanup();
      reject(new MonzoAuthError("Timed out waiting for Monzo OAuth callback."));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      server.close();
    };

    server.on("error", (err) => {
      cleanup();
      reject(
        new MonzoAuthError(
          `Could not start local OAuth callback server on ${host}:${port}: ${err.message}`
        )
      );
    });

    server.listen(port, host);
  });
}

export async function runOAuthFlow(config: MonzoConfig): Promise<void> {
  if (!config.clientId || !config.clientSecret) {
    throw new MonzoAuthError(
      "MONZO_CLIENT_ID and MONZO_CLIENT_SECRET must be set in your environment.\n" +
        "Create a Confidential OAuth client at https://developers.monzo.com/ with redirect URL:\n" +
        `  ${config.redirectUri}`
    );
  }

  const state = crypto.randomBytes(24).toString("hex");
  const authorizeUrl = buildAuthorizeUrl(config, state);

  console.error("Starting Monzo OAuth 2.0 flow...");
  console.error(`Listening for callback at: ${config.redirectUri}`);
  console.error("\nOpen this URL in your browser to authorize:");
  console.error(`  ${authorizeUrl}\n`);

  const callbackPromise = waitForOAuthCallback(config.redirectUri, state);
  openBrowser(authorizeUrl);

  const code = await callbackPromise;
  console.error("Authorization code received. Exchanging for tokens...");

  const tokenResponse = await exchangeAuthorizationCode(config, code);
  const stored = tokenResponseToStored(tokenResponse);
  const store = new TokenStore(config.tokenPath);
  await store.write(stored);

  console.error(`Tokens saved to ${config.tokenPath}`);
  if (!stored.refresh_token) {
    console.error(
      "Warning: No refresh_token was returned. To enable automatic token refresh, " +
        "configure your OAuth client as 'Confidential' in the Monzo Developer Portal."
    );
  }

  // Monzo requires Strong Customer Authentication (push notification in the Monzo app)
  // before the token can access accounts/balances/transactions.
  console.error(
    "\nAction required: Check your Monzo mobile app and approve the 'Allow access to your data' notification."
  );

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stderr,
  });

  try {
    await rl.question("Press Enter once you have approved access in the Monzo app...");
  } finally {
    rl.close();
  }

  const verifyResp = await fetch(`${config.apiBaseUrl}/accounts`, {
    headers: {
      Authorization: `Bearer ${stored.access_token}`,
      Accept: "application/json",
    },
  });

  if (verifyResp.ok) {
    const data = (await verifyResp.json()) as { accounts?: unknown[] };
    const count = Array.isArray(data.accounts) ? data.accounts.length : 0;
    console.error(`Success! Verified access to ${count} Monzo account(s).`);
  } else {
    const text = await verifyResp.text().catch(() => "");
    console.error(
      `Warning: Verification check returned HTTP ${verifyResp.status}: ${text || verifyResp.statusText}\n` +
        "If you haven't approved the in-app notification yet, approve it now—your tokens are already saved."
    );
  }
}
