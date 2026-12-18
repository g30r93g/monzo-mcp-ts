import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MonzoAuthError,
  TokenProvider,
  TokenStore,
} from "../src/auth/token-store.js";
import type { MonzoConfig } from "../src/config.js";

describe("TokenProvider", () => {
  let tmpDir: string;
  let tokenPath: string;
  let baseConfig: MonzoConfig;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "monzo-mcp-test-"));
    tokenPath = path.join(tmpDir, "tokens.json");
    baseConfig = {
      apiBaseUrl: "https://api.monzo.com",
      authBaseUrl: "https://auth.monzo.com",
      clientId: "oauth2client_test",
      clientSecret: "mnzconf.secret",
      redirectUri: "http://127.0.0.1:43210/callback",
      tokenPath,
    };
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("returns static MONZO_ACCESS_TOKEN without reading token file", async () => {
    const provider = new TokenProvider({
      config: { ...baseConfig, staticAccessToken: "static-token-123" },
    });

    expect(provider.isStaticTokenMode()).toBe(true);
    expect(await provider.getAccessToken()).toBe("static-token-123");
    await expect(provider.forceRefresh()).rejects.toThrow(MonzoAuthError);
  });

  it("returns valid stored token without refreshing", async () => {
    const store = new TokenStore(tokenPath);
    await store.write({
      access_token: "valid-token",
      refresh_token: "refresh-1",
      token_type: "Bearer",
      expires_at: 200_000,
    });

    const fetchFn = vi.fn();
    const provider = new TokenProvider({
      config: baseConfig,
      store,
      fetchFn: fetchFn as unknown as typeof fetch,
      now: () => 100_000,
    });

    expect(await provider.getAccessToken()).toBe("valid-token");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("deduplicates concurrent token refreshes into a single OAuth call", async () => {
    const store = new TokenStore(tokenPath);
    await store.write({
      access_token: "expired-token",
      refresh_token: "refresh-1",
      token_type: "Bearer",
      expires_at: 100_000,
    });

    const fetchFn = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return new Response(
        JSON.stringify({
          access_token: "new-token",
          refresh_token: "refresh-2",
          token_type: "Bearer",
          expires_in: 3600,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const provider = new TokenProvider({
      config: baseConfig,
      store,
      fetchFn: fetchFn as unknown as typeof fetch,
      now: () => 95_000, // Within 60s buffer -> triggers refresh
    });

    const [t1, t2, t3] = await Promise.all([
      provider.getAccessToken(),
      provider.getAccessToken(),
      provider.getAccessToken(),
    ]);

    expect(t1).toBe("new-token");
    expect(t2).toBe("new-token");
    expect(t3).toBe("new-token");
    expect(fetchFn).toHaveBeenCalledTimes(1);

    const persisted = await store.read();
    expect(persisted?.access_token).toBe("new-token");
    expect(persisted?.refresh_token).toBe("refresh-2");
  });

  it("throws actionable error when expired token has no refresh_token", async () => {
    const store = new TokenStore(tokenPath);
    await store.write({
      access_token: "expired-non-confidential",
      token_type: "Bearer",
      expires_at: 50_000,
    });

    const provider = new TokenProvider({
      config: baseConfig,
      store,
      now: () => 100_000,
    });

    await expect(provider.getAccessToken()).rejects.toThrow(/Confidential/);
  });
});
