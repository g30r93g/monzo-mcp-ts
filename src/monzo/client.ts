import crypto from "node:crypto";
import type { TokenProvider } from "../auth/token-store.js";
import type {
  MonzoAccount,
  MonzoApiErrorBody,
  MonzoBalance,
  MonzoPot,
  MonzoTransaction,
  WhoAmIResponse,
} from "./types.js";

export class MonzoApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly rawMessage?: string
  ) {
    super(message);
    this.name = "MonzoApiError";
  }
}

export interface MonzoClientOptions {
  apiBaseUrl: string;
  tokenProvider: TokenProvider;
  fetchFn?: typeof fetch;
}

export interface ListTransactionsParams {
  accountId: string;
  since?: string;
  before?: string;
  limit?: number;
  expandMerchant?: boolean;
}

export interface AnnotateTransactionParams {
  notes?: string;
  metadata?: Record<string, string>;
}

export class MonzoClient {
  private readonly apiBaseUrl: string;
  private readonly tokenProvider: TokenProvider;
  private readonly fetchFn: typeof fetch;

  constructor(options: MonzoClientOptions) {
    this.apiBaseUrl = options.apiBaseUrl.replace(/\/+$/, "");
    this.tokenProvider = options.tokenProvider;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async whoAmI(): Promise<WhoAmIResponse> {
    return this.request<WhoAmIResponse>("GET", "/ping/whoami");
  }

  async listAccounts(accountType?: string): Promise<MonzoAccount[]> {
    const query = new URLSearchParams();
    if (accountType) {
      query.set("account_type", accountType);
    }
    const res = await this.request<{ accounts: MonzoAccount[] }>(
      "GET",
      "/accounts",
      { query }
    );
    return res.accounts ?? [];
  }

  async getBalance(accountId: string): Promise<MonzoBalance> {
    const query = new URLSearchParams({ account_id: accountId });
    return this.request<MonzoBalance>("GET", "/balance", { query });
  }

  async listPots(accountId: string): Promise<MonzoPot[]> {
    const query = new URLSearchParams({ current_account_id: accountId });
    const res = await this.request<{ pots: MonzoPot[] }>("GET", "/pots", {
      query,
    });
    return res.pots ?? [];
  }

  async depositToPot(
    potId: string,
    sourceAccountId: string,
    amountMinorUnits: number,
    dedupeId: string = crypto.randomUUID()
  ): Promise<MonzoPot> {
    const form = new URLSearchParams({
      source_account_id: sourceAccountId,
      amount: String(amountMinorUnits),
      dedupe_id: dedupeId,
    });
    return this.request<MonzoPot>(
      "PUT",
      `/pots/${encodeURIComponent(potId)}/deposit`,
      { form }
    );
  }

  async withdrawFromPot(
    potId: string,
    destinationAccountId: string,
    amountMinorUnits: number,
    dedupeId: string = crypto.randomUUID()
  ): Promise<MonzoPot> {
    const form = new URLSearchParams({
      destination_account_id: destinationAccountId,
      amount: String(amountMinorUnits),
      dedupe_id: dedupeId,
    });
    return this.request<MonzoPot>(
      "PUT",
      `/pots/${encodeURIComponent(potId)}/withdraw`,
      { form }
    );
  }

  async listTransactions(
    params: ListTransactionsParams
  ): Promise<MonzoTransaction[]> {
    const query = new URLSearchParams({ account_id: params.accountId });
    if (params.since) {
      query.set("since", params.since);
    }
    if (params.before) {
      query.set("before", params.before);
    }
    if (params.limit !== undefined) {
      query.set("limit", String(params.limit));
    }
    if (params.expandMerchant !== false) {
      query.append("expand[]", "merchant");
    }

    const res = await this.request<{ transactions: MonzoTransaction[] }>(
      "GET",
      "/transactions",
      { query }
    );
    return res.transactions ?? [];
  }

  async getTransaction(
    transactionId: string,
    expandMerchant: boolean = true
  ): Promise<MonzoTransaction> {
    const query = new URLSearchParams();
    if (expandMerchant) {
      query.append("expand[]", "merchant");
    }
    const res = await this.request<{ transaction: MonzoTransaction }>(
      "GET",
      `/transactions/${encodeURIComponent(transactionId)}`,
      { query }
    );
    return res.transaction;
  }

  async annotateTransaction(
    transactionId: string,
    params: AnnotateTransactionParams
  ): Promise<MonzoTransaction> {
    const form = new URLSearchParams();
    if (params.notes !== undefined) {
      form.set("metadata[notes]", params.notes);
    }
    if (params.metadata) {
      for (const [key, value] of Object.entries(params.metadata)) {
        form.set(`metadata[${key}]`, value);
      }
    }

    const res = await this.request<{ transaction: MonzoTransaction }>(
      "PATCH",
      `/transactions/${encodeURIComponent(transactionId)}`,
      { form }
    );
    return res.transaction;
  }

  private async request<T>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    options: { query?: URLSearchParams; form?: URLSearchParams } = {},
    allowAuthRetry: boolean = true
  ): Promise<T> {
    const token = await this.tokenProvider.getAccessToken();
    const url = new URL(path, `${this.apiBaseUrl}/`);
    if (options.query) {
      for (const [k, v] of options.query.entries()) {
        url.searchParams.append(k, v);
      }
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    };

    let body: string | undefined;
    if (options.form) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      body = options.form.toString();
    }

    const response = await this.fetchFn(url.toString(), {
      method,
      headers,
      body,
    });

    if (response.status === 401 && allowAuthRetry && !this.tokenProvider.isStaticTokenMode()) {
      await this.tokenProvider.forceRefresh();
      return this.request<T>(method, path, options, false);
    }

    if (!response.ok) {
      throw await this.buildApiError(response, path);
    }

    return (await response.json()) as T;
  }

  private async buildApiError(
    response: Response,
    path: string
  ): Promise<MonzoApiError> {
    let parsed: MonzoApiErrorBody | null = null;
    let rawText = "";
    try {
      rawText = await response.text();
      parsed = JSON.parse(rawText) as MonzoApiErrorBody;
    } catch {
      // Non-JSON error body
    }

    const code = parsed?.code || parsed?.error;
    const detail = parsed?.message || parsed?.error_description || rawText || response.statusText;

    let hint = "";
    if (response.status === 401) {
      hint =
        " Authentication failed. Check MONZO_ACCESS_TOKEN or re-run `monzo-mcp auth`.";
    } else if (
      response.status === 403 &&
      (code === "forbidden.insufficient_permissions" ||
        detail.toLowerCase().includes("verification") ||
        detail.toLowerCase().includes("90 days"))
    ) {
      if (path.startsWith("/transactions")) {
        hint =
          " Note: Monzo restricts transaction history to the last 90 days after the first 5 minutes following OAuth approval, and requires in-app SCA approval.";
      } else {
        hint =
          " Ensure you approved the 'Allow access to your data' push notification in the Monzo mobile app.";
      }
    }

    const message = `Monzo API error (HTTP ${response.status}${code ? ` ${code}` : ""}): ${detail}${hint}`;
    return new MonzoApiError(message, response.status, code, detail);
  }
}
