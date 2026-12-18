import fs from "node:fs/promises";
import path from "node:path";
import type { MonzoConfig } from "../config.js";

export interface StoredTokens {
  access_token: string;
  refresh_token?: string;
  token_type: string;
  expires_at: number; // Unix timestamp in milliseconds
  user_id?: string;
  client_id?: string;
}

export interface OAuthTokenResponse {
  access_token: string;
  client_id?: string;
  expires_in: number;
  refresh_token?: string;
  token_type: string;
  user_id?: string;
}

export class MonzoAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MonzoAuthError";
  }
}

export class TokenStore {
  constructor(private readonly filePath: string) {}

  async read(): Promise<StoredTokens | null> {
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<StoredTokens>;
      if (!parsed.access_token || typeof parsed.expires_at !== "number") {
        return null;
      }
      return {
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token,
        token_type: parsed.token_type || "Bearer",
        expires_at: parsed.expires_at,
        user_id: parsed.user_id,
        client_id: parsed.client_id,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return null;
      }
      throw new MonzoAuthError(
        `Failed to read token file at ${this.filePath}: ${(error as Error).message}`
      );
    }
  }

  async write(tokens: StoredTokens): Promise<void> {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const tmpPath = `${this.filePath}.${process.pid}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(tokens, null, 2) + "\n", {
      mode: 0o600,
    });
    await fs.rename(tmpPath, this.filePath);
    try {
      await fs.chmod(this.filePath, 0o600);
    } catch {
      // Ignore chmod errors on filesystems that don't support POSIX modes
    }
  }
}

export function tokenResponseToStored(
  response: OAuthTokenResponse,
  nowMs: number = Date.now()
): StoredTokens {
  return {
    access_token: response.access_token,
    refresh_token: response.refresh_token,
    token_type: response.token_type || "Bearer",
    expires_at: nowMs + response.expires_in * 1000,
    user_id: response.user_id,
    client_id: response.client_id,
  };
}

export interface TokenProviderOptions {
  config: MonzoConfig;
  store?: TokenStore;
  fetchFn?: typeof fetch;
  now?: () => number;
  expiryBufferMs?: number;
}

/**
 * Provides valid Monzo Bearer tokens, supporting both:
 * 1. Static MONZO_ACCESS_TOKEN (for quick start / API Playground)
 * 2. Stored OAuth tokens with single-flight automatic refresh
 */
export class TokenProvider {
  private readonly config: MonzoConfig;
  private readonly store: TokenStore;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private readonly expiryBufferMs: number;

  private cachedTokens: StoredTokens | null = null;
  private refreshInFlight: Promise<string> | null = null;

  constructor(options: TokenProviderOptions) {
    this.config = options.config;
    this.store = options.store ?? new TokenStore(options.config.tokenPath);
    this.fetchFn = options.fetchFn ?? fetch;
    this.now = options.now ?? (() => Date.now());
    this.expiryBufferMs = options.expiryBufferMs ?? 60_000;
  }

  isStaticTokenMode(): boolean {
    return Boolean(this.config.staticAccessToken);
  }

  async getAccessToken(): Promise<string> {
    if (this.config.staticAccessToken) {
      return this.config.staticAccessToken;
    }

    const tokens = await this.loadTokens();
    if (!tokens) {
      throw new MonzoAuthError(
        `No Monzo credentials found. Either run "monzo-mcp auth" to authenticate via OAuth 2.0, ` +
          `or set MONZO_ACCESS_TOKEN in your environment.`
      );
    }

    if (this.now() < tokens.expires_at - this.expiryBufferMs) {
      return tokens.access_token;
    }

    return this.refreshAccessToken(tokens);
  }

  /**
   * Forces a refresh after a 401 response. In static token mode, throws an actionable error.
   */
  async forceRefresh(): Promise<string> {
    if (this.config.staticAccessToken) {
      throw new MonzoAuthError(
        "Your static MONZO_ACCESS_TOKEN was rejected (401 Unauthorized). " +
          "Generate a new token from the Monzo Developer Playground, or switch to OAuth 2.0 with `monzo-mcp auth`."
      );
    }

    const tokens = await this.loadTokens();
    if (!tokens) {
      throw new MonzoAuthError(
        'No stored OAuth tokens found. Run "monzo-mcp auth" to authenticate.'
      );
    }

    return this.refreshAccessToken(tokens);
  }

  private async loadTokens(): Promise<StoredTokens | null> {
    if (this.cachedTokens) {
      return this.cachedTokens;
    }
    this.cachedTokens = await this.store.read();
    return this.cachedTokens;
  }

  /**
   * Single-flight refresh: Monzo invalidates the previous access token whenever a new one is minted,
   * so concurrent callers share the same in-flight refresh request.
   */
  private async refreshAccessToken(tokens: StoredTokens): Promise<string> {
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }

    this.refreshInFlight = this.executeRefresh(tokens).finally(() => {
      this.refreshInFlight = null;
    });

    return this.refreshInFlight;
  }

  private async executeRefresh(tokens: StoredTokens): Promise<string> {
    if (!tokens.refresh_token) {
      throw new MonzoAuthError(
        "Monzo access token expired and no refresh_token is available. " +
          "Ensure your OAuth client is configured as 'Confidential' in the Monzo Developer Portal, " +
          'then re-run "monzo-mcp auth".'
      );
    }

    if (!this.config.clientId || !this.config.clientSecret) {
      throw new MonzoAuthError(
        "Cannot refresh expired Monzo token because MONZO_CLIENT_ID and MONZO_CLIENT_SECRET are not set."
      );
    }

    const body = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      refresh_token: tokens.refresh_token,
    });

    const response = await this.fetchFn(`${this.config.apiBaseUrl}/oauth2/token`, {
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
        `Failed to refresh Monzo OAuth token (HTTP ${response.status}): ${errorText || response.statusText}. ` +
          'Try re-authenticating with "monzo-mcp auth".'
      );
    }

    const data = (await response.json()) as OAuthTokenResponse;
    const updated = tokenResponseToStored(
      {
        ...data,
        refresh_token: data.refresh_token ?? tokens.refresh_token,
      },
      this.now()
    );

    await this.store.write(updated);
    this.cachedTokens = updated;
    return updated.access_token;
  }
}
