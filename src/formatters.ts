import type {
  MonzoAccount,
  MonzoBalance,
  MonzoMerchant,
  MonzoPot,
  MonzoTransaction,
} from "./monzo/types.js";

const ZERO_DECIMAL_CURRENCIES = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "JPY",
  "KMF",
  "KRW",
  "MGA",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);

export function getCurrencyExponent(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2;
}

export function formatMinorUnits(
  amountMinor: number,
  currency: string = "GBP"
): string {
  const upperCurrency = currency.toUpperCase();
  const exponent = getCurrencyExponent(upperCurrency);
  const major = amountMinor / 10 ** exponent;

  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: upperCurrency,
      minimumFractionDigits: exponent,
      maximumFractionDigits: exponent,
    }).format(major);
  } catch {
    return `${major.toFixed(exponent)} ${upperCurrency}`;
  }
}

/**
 * Converts a major-unit decimal amount (e.g., 12.50 GBP) to integer minor units (1250).
 * Rejects non-positive, non-finite, or over-precision values to prevent accidental transfers.
 */
export function majorToMinorUnits(
  amountMajor: number,
  currency: string = "GBP"
): number {
  if (!Number.isFinite(amountMajor) || amountMajor <= 0) {
    throw new Error("Amount must be a positive finite number.");
  }
  const exponent = getCurrencyExponent(currency);
  const factor = 10 ** exponent;
  const scaled = amountMajor * factor;
  const rounded = Math.round(scaled);

  if (Math.abs(scaled - rounded) > 1e-6) {
    throw new Error(
      `Amount ${amountMajor} has more than ${exponent} decimal place(s) for ${currency.toUpperCase()}.`
    );
  }
  if (rounded <= 0) {
    throw new Error("Amount in minor units must be at least 1.");
  }
  return rounded;
}

export function formatAccount(account: MonzoAccount) {
  return {
    id: account.id,
    type: account.type,
    description: account.description,
    currency: account.currency ?? "GBP",
    closed: account.closed,
    created: account.created,
    ...(account.sort_code ? { sort_code: account.sort_code } : {}),
    ...(account.account_number ? { account_number: account.account_number } : {}),
    ...(account.owners?.length
      ? {
          owners: account.owners.map(
            (o) => o.preferred_name || o.preferred_first_name || o.user_id
          ),
        }
      : {}),
  };
}

export function formatBalance(balance: MonzoBalance, accountId: string) {
  return {
    account_id: accountId,
    currency: balance.currency,
    balance_formatted: formatMinorUnits(balance.balance, balance.currency),
    balance_minor_units: balance.balance,
    total_balance_formatted: formatMinorUnits(
      balance.total_balance,
      balance.currency
    ),
    total_balance_minor_units: balance.total_balance,
    spend_today_formatted: formatMinorUnits(
      balance.spend_today,
      balance.currency
    ),
    spend_today_minor_units: balance.spend_today,
  };
}

export function formatPot(pot: MonzoPot) {
  return {
    id: pot.id,
    name: pot.name,
    currency: pot.currency,
    balance_formatted: formatMinorUnits(pot.balance, pot.currency),
    balance_minor_units: pot.balance,
    ...(pot.goal_amount !== undefined
      ? {
          goal_formatted: formatMinorUnits(pot.goal_amount, pot.currency),
          goal_minor_units: pot.goal_amount,
        }
      : {}),
    type: pot.type,
    locked: Boolean(pot.locked),
    deleted: pot.deleted,
    round_up: Boolean(pot.round_up),
    updated: pot.updated,
  };
}

function extractMerchantSummary(merchant: MonzoMerchant | string | null) {
  if (!merchant) return null;
  if (typeof merchant === "string") return { id: merchant };
  return {
    id: merchant.id,
    name: merchant.name,
    category: merchant.category,
    online: merchant.online,
    ...(merchant.address?.short_formatted
      ? { location: merchant.address.short_formatted }
      : {}),
  };
}

export function formatTransactionSummary(tx: MonzoTransaction) {
  const merchant = extractMerchantSummary(tx.merchant);
  const merchantName =
    merchant && "name" in merchant ? merchant.name : undefined;

  return {
    id: tx.id,
    created: tx.created,
    amount_formatted: formatMinorUnits(tx.amount, tx.currency),
    amount_minor_units: tx.amount,
    currency: tx.currency,
    ...(tx.local_currency && tx.local_currency !== tx.currency
      ? {
          local_amount_formatted: formatMinorUnits(
            tx.local_amount,
            tx.local_currency
          ),
          local_currency: tx.local_currency,
        }
      : {}),
    merchant: merchantName ?? tx.counterparty?.name ?? tx.description,
    description: tx.description,
    category: tx.category,
    ...(tx.notes ? { notes: tx.notes } : {}),
    settled: Boolean(tx.settled),
    ...(tx.decline_reason ? { decline_reason: tx.decline_reason } : {}),
  };
}

export function formatTransactionDetail(tx: MonzoTransaction) {
  return {
    ...formatTransactionSummary(tx),
    account_id: tx.account_id,
    settled_at: tx.settled || null,
    is_load: tx.is_load,
    include_in_spending: tx.include_in_spending,
    scheme: tx.scheme,
    merchant_details: extractMerchantSummary(tx.merchant),
    counterparty: tx.counterparty ?? null,
    metadata: tx.metadata,
  };
}
