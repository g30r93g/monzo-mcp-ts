import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import type { MonzoConfig } from "../src/config.js";
import type { MonzoClient } from "../src/monzo/client.js";
import { createMonzoMcpServer } from "../src/server.js";

const testConfig: MonzoConfig = {
  apiBaseUrl: "https://api.monzo.com",
  authBaseUrl: "https://auth.monzo.com",
  redirectUri: "http://127.0.0.1:43210/callback",
  tokenPath: "/tmp/nonexistent-tokens.json",
  staticAccessToken: "test-token",
};

function createMockMonzoClient(): MonzoClient {
  return {
    whoAmI: vi.fn(async () => ({
      authenticated: true,
      client_id: "oauth2client_1",
      user_id: "user_1",
    })),
    listAccounts: vi.fn(async () => [
      {
        id: "acc_retail",
        closed: false,
        created: "2022-01-01T00:00:00Z",
        description: "Personal Account",
        type: "uk_retail",
        currency: "GBP",
      },
    ]),
    getBalance: vi.fn(async () => ({
      balance: 25000,
      total_balance: 75000,
      currency: "GBP",
      spend_today: -1500,
    })),
    listPots: vi.fn(async () => [
      {
        id: "pot_1",
        name: "Rainy Day",
        balance: 50000,
        currency: "GBP",
        created: "2023-01-01T00:00:00Z",
        updated: "2026-12-01T00:00:00Z",
        deleted: false,
      },
      {
        id: "pot_old",
        name: "Old Pot",
        balance: 0,
        currency: "GBP",
        created: "2022-01-01T00:00:00Z",
        updated: "2023-01-01T00:00:00Z",
        deleted: true,
      },
    ]),
    depositToPot: vi.fn(async (_potId, _accId, amount) => ({
      id: "pot_1",
      name: "Rainy Day",
      balance: 50000 + amount,
      currency: "GBP",
      created: "2023-01-01T00:00:00Z",
      updated: "2026-12-18T00:00:00Z",
      deleted: false,
    })),
    withdrawFromPot: vi.fn(async (_potId, _accId, amount) => ({
      id: "pot_1",
      name: "Rainy Day",
      balance: 50000 - amount,
      currency: "GBP",
      created: "2023-01-01T00:00:00Z",
      updated: "2026-12-18T00:00:00Z",
      deleted: false,
    })),
    listTransactions: vi.fn(async () => [
      {
        id: "tx_1",
        created: "2026-12-10T12:00:00Z",
        description: "TESCO STORES",
        amount: -3250,
        currency: "GBP",
        local_amount: -3250,
        local_currency: "GBP",
        merchant: { id: "m_1", name: "Tesco", category: "groceries" },
        notes: "",
        metadata: {},
        category: "groceries",
        is_load: false,
        settled: "2026-12-11T00:00:00Z",
        account_id: "acc_retail",
      },
      {
        id: "tx_2",
        created: "2026-12-11T09:00:00Z",
        description: "TFL TRAVEL",
        amount: -280,
        currency: "GBP",
        local_amount: -280,
        local_currency: "GBP",
        merchant: { id: "m_2", name: "TfL", category: "transport" },
        notes: "",
        metadata: {},
        category: "transport",
        is_load: false,
        settled: "2026-12-12T00:00:00Z",
        account_id: "acc_retail",
      },
    ]),
    getTransaction: vi.fn(async (id: string) => ({
      id,
      created: "2026-12-10T12:00:00Z",
      description: "TESCO STORES",
      amount: -3250,
      currency: "GBP",
      local_amount: -3250,
      local_currency: "GBP",
      merchant: { id: "m_1", name: "Tesco", category: "groceries" },
      notes: "Weekly shop",
      metadata: { notes: "Weekly shop" },
      category: "groceries",
      is_load: false,
      settled: "2026-12-11T00:00:00Z",
      account_id: "acc_retail",
    })),
    annotateTransaction: vi.fn(async (id: string, params) => ({
      id,
      created: "2026-12-10T12:00:00Z",
      description: "TESCO STORES",
      amount: -3250,
      currency: "GBP",
      local_amount: -3250,
      local_currency: "GBP",
      merchant: { id: "m_1", name: "Tesco", category: "groceries" },
      notes: params.notes ?? "",
      metadata: params.metadata ?? {},
      category: "groceries",
      is_load: false,
      settled: "2026-12-11T00:00:00Z",
      account_id: "acc_retail",
    })),
  } as unknown as MonzoClient;
}

async function connectTestPair(readOnly: boolean = false) {
  const mockMonzo = createMockMonzoClient();
  const server = createMonzoMcpServer({
    config: testConfig,
    readOnly,
    client: mockMonzo,
  });
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return { server, client, mockMonzo };
}

describe("Monzo MCP Server", () => {
  it("registers all 9 tools by default (read-write mode)", async () => {
    const { client } = await connectTestPair(false);
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();

    expect(names).toEqual([
      "annotate_transaction",
      "deposit_to_pot",
      "get_balance",
      "get_transaction",
      "list_accounts",
      "list_pots",
      "list_transactions",
      "whoami",
      "withdraw_from_pot",
    ]);
  });

  it("omits write tools in --read-only mode", async () => {
    const { client } = await connectTestPair(true);
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();

    expect(names).toEqual([
      "get_balance",
      "get_transaction",
      "list_accounts",
      "list_pots",
      "list_transactions",
      "whoami",
    ]);
  });

  it("auto-resolves account ID for get_balance and formats currency", async () => {
    const { client, mockMonzo } = await connectTestPair(false);
    const result = await client.callTool({ name: "get_balance", arguments: {} });
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    const parsed = JSON.parse(text);

    expect(mockMonzo.getBalance).toHaveBeenCalledWith("acc_retail");
    expect(parsed.balance_formatted).toBe("£250.00");
    expect(parsed.total_balance_formatted).toBe("£750.00");
  });

  it("converts major units to minor units on deposit_to_pot", async () => {
    const { client, mockMonzo } = await connectTestPair(false);
    const result = await client.callTool({
      name: "deposit_to_pot",
      arguments: { pot_id: "pot_1", amount: 25.5 },
    });
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    const parsed = JSON.parse(text);

    expect(mockMonzo.depositToPot).toHaveBeenCalledWith(
      "pot_1",
      "acc_retail",
      2550,
      undefined
    );
    expect(parsed.deposited_formatted).toBe("£25.50");
    expect(parsed.pot.balance_formatted).toBe("£525.50");
  });

  it("filters transactions by merchant and category", async () => {
    const { client } = await connectTestPair(false);
    const result = await client.callTool({
      name: "list_transactions",
      arguments: { merchant: "tesco", category: "groceries" },
    });
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    const parsed = JSON.parse(text);

    expect(parsed.count).toBe(1);
    expect(parsed.transactions[0].merchant).toBe("Tesco");
  });
});
