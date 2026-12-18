import { describe, expect, it } from "vitest";
import {
  formatBalance,
  formatMinorUnits,
  formatTransactionSummary,
  majorToMinorUnits,
} from "../src/formatters.js";

describe("formatters", () => {
  it("formats GBP minor units cleanly", () => {
    expect(formatMinorUnits(1250, "GBP")).toBe("£12.50");
    expect(formatMinorUnits(-500, "GBP")).toBe("-£5.00");
    expect(formatMinorUnits(0, "GBP")).toBe("£0.00");
  });

  it("handles zero-decimal currencies like JPY", () => {
    expect(formatMinorUnits(1500, "JPY")).toBe("JP¥1,500");
    expect(majorToMinorUnits(1500, "JPY")).toBe(1500);
    expect(() => majorToMinorUnits(15.5, "JPY")).toThrow(/decimal/);
  });

  it("converts major units to minor units safely", () => {
    expect(majorToMinorUnits(10, "GBP")).toBe(1000);
    expect(majorToMinorUnits(19.99, "GBP")).toBe(1999);
    expect(majorToMinorUnits(0.01, "GBP")).toBe(1);
    expect(() => majorToMinorUnits(0, "GBP")).toThrow(/positive/);
    expect(() => majorToMinorUnits(-5, "GBP")).toThrow(/positive/);
    expect(() => majorToMinorUnits(1.234, "GBP")).toThrow(/decimal/);
  });

  it("formats balance with both formatted and minor unit fields", () => {
    const result = formatBalance(
      {
        balance: 15000,
        total_balance: 50000,
        currency: "GBP",
        spend_today: -1250,
      },
      "acc_123"
    );

    expect(result).toEqual({
      account_id: "acc_123",
      currency: "GBP",
      balance_formatted: "£150.00",
      balance_minor_units: 15000,
      total_balance_formatted: "£500.00",
      total_balance_minor_units: 50000,
      spend_today_formatted: "-£12.50",
      spend_today_minor_units: -1250,
    });
  });

  it("formats transaction summaries with merchant name and foreign currency", () => {
    const summary = formatTransactionSummary({
      id: "tx_1",
      created: "2026-12-01T10:00:00Z",
      description: "PRET A MANGER",
      amount: -450,
      currency: "GBP",
      local_amount: -520,
      local_currency: "EUR",
      merchant: {
        id: "merch_1",
        name: "Pret A Manger",
        category: "eating_out",
      },
      notes: "Lunch",
      metadata: {},
      category: "eating_out",
      is_load: false,
      settled: "2026-12-02T00:00:00Z",
      account_id: "acc_123",
    });

    expect(summary.merchant).toBe("Pret A Manger");
    expect(summary.amount_formatted).toBe("-£4.50");
    expect(summary.local_currency).toBe("EUR");
    expect(summary.settled).toBe(true);
    expect(summary.notes).toBe("Lunch");
  });
});
