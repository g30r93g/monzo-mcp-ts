import { describe, expect, it, vi } from "vitest";
import type { TokenProvider } from "../src/auth/token-store.js";
import { MonzoApiError, MonzoClient } from "../src/monzo/client.js";

function createMockTokenProvider(
  token: string = "tok_1",
  staticMode: boolean = false
): TokenProvider {
  let current = token;
  return {
    isStaticTokenMode: () => staticMode,
    getAccessToken: vi.fn(async () => current),
    forceRefresh: vi.fn(async () => {
      current = "tok_refreshed";
      return current;
    }),
  } as unknown as TokenProvider;
}

describe("MonzoClient", () => {
  it("sends form-urlencoded body on pot deposits", async () => {
    const fetchFn = vi.fn(async (url: string | URL, init?: RequestInit) => {
      expect(String(url)).toBe("https://api.monzo.com/pots/pot_1/deposit");
      expect(init?.method).toBe("PUT");
      expect((init?.headers as Record<string, string>)["Content-Type"]).toBe(
        "application/x-www-form-urlencoded"
      );
      const params = new URLSearchParams(String(init?.body));
      expect(params.get("source_account_id")).toBe("acc_1");
      expect(params.get("amount")).toBe("2500");
      expect(params.get("dedupe_id")).toBe("dedupe-abc");

      return new Response(
        JSON.stringify({
          id: "pot_1",
          name: "Savings",
          balance: 12500,
          currency: "GBP",
          created: "2026-01-01T00:00:00Z",
          updated: "2026-12-01T00:00:00Z",
          deleted: false,
        }),
        { status: 200 }
      );
    });

    const client = new MonzoClient({
      apiBaseUrl: "https://api.monzo.com",
      tokenProvider: createMockTokenProvider(),
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const pot = await client.depositToPot("pot_1", "acc_1", 2500, "dedupe-abc");
    expect(pot.balance).toBe(12500);
  });

  it("retries once after refreshing token on 401", async () => {
    const tokenProvider = createMockTokenProvider("tok_old", false);
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "unauthorized", message: "Expired" }), {
          status: 401,
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            authenticated: true,
            client_id: "c1",
            user_id: "u1",
          }),
          { status: 200 }
        )
      );

    const client = new MonzoClient({
      apiBaseUrl: "https://api.monzo.com",
      tokenProvider,
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const whoami = await client.whoAmI();
    expect(whoami.user_id).toBe("u1");
    expect(tokenProvider.forceRefresh).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("includes helpful 90-day hint on 403 insufficient permissions for /transactions", async () => {
    const fetchFn = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          code: "forbidden.insufficient_permissions",
          message: "Verification required",
        }),
        { status: 403 }
      );
    });

    const client = new MonzoClient({
      apiBaseUrl: "https://api.monzo.com",
      tokenProvider: createMockTokenProvider(),
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    await expect(
      client.listTransactions({ accountId: "acc_1" })
    ).rejects.toThrow(/90 days/);
    await expect(
      client.listTransactions({ accountId: "acc_1" })
    ).rejects.toBeInstanceOf(MonzoApiError);
  });
});
