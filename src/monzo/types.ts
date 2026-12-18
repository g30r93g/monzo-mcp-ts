export interface WhoAmIResponse {
  authenticated: boolean;
  client_id: string;
  user_id: string;
}

export interface MonzoOwner {
  user_id: string;
  preferred_name?: string;
  preferred_first_name?: string;
}

export interface MonzoAccount {
  id: string;
  closed: boolean;
  created: string;
  description: string;
  type: string;
  currency?: string;
  country_code?: string;
  owners?: MonzoOwner[];
  account_number?: string;
  sort_code?: string;
}

export interface MonzoBalance {
  balance: number;
  total_balance: number;
  balance_including_flexible_savings?: boolean;
  currency: string;
  spend_today: number;
  local_currency?: string;
  local_exchange_rate?: number;
  local_spend?: Array<{ spend_today: number; currency: string }>;
}

export interface MonzoPot {
  id: string;
  name: string;
  style?: string;
  balance: number;
  currency: string;
  type?: string;
  product_id?: string;
  current_account_id?: string;
  created: string;
  updated: string;
  deleted: boolean;
  locked?: boolean;
  goal_amount?: number;
  round_up?: boolean;
}

export interface MonzoMerchantAddress {
  short_formatted?: string;
  formatted?: string;
  address?: string;
  city?: string;
  region?: string;
  country?: string;
  postcode?: string;
  latitude?: number;
  longitude?: number;
}

export interface MonzoMerchant {
  id: string;
  group_id?: string;
  name: string;
  logo?: string;
  emoji?: string;
  category?: string;
  online?: boolean;
  atm?: boolean;
  address?: MonzoMerchantAddress;
}

export interface MonzoTransaction {
  id: string;
  created: string;
  description: string;
  amount: number;
  currency: string;
  merchant: MonzoMerchant | string | null;
  notes: string;
  metadata: Record<string, string>;
  account_balance?: number;
  category: string;
  is_load: boolean;
  settled: string;
  local_amount: number;
  local_currency: string;
  updated?: string;
  account_id: string;
  scheme?: string;
  dedupe_id?: string;
  originator?: boolean;
  include_in_spending?: boolean;
  decline_reason?: string;
  counterparty?: {
    account_id?: string;
    name?: string;
    preferred_name?: string;
    user_id?: string;
  };
}

export interface MonzoApiErrorBody {
  code?: string;
  message?: string;
  error?: string;
  error_description?: string;
}
