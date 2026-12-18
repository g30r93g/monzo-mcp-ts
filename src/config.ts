import os from "node:os";
import path from "node:path";

export const MONZO_API_BASE_URL = "https://api.monzo.com";
export const MONZO_AUTH_BASE_URL = "https://auth.monzo.com";
export const DEFAULT_REDIRECT_URI = "http://127.0.0.1:43210/callback";

export interface MonzoConfig {
  apiBaseUrl: string;
  authBaseUrl: string;
  clientId?: string;
  clientSecret?: string;
  redirectUri: string;
  tokenPath: string;
  staticAccessToken?: string;
  defaultAccountId?: string;
}

function expandHome(filePath: string): string {
  if (filePath.startsWith("~/") || filePath === "~") {
    return path.join(os.homedir(), filePath.slice(1));
  }
  return filePath;
}

export function getDefaultTokenPath(): string {
  const xdgConfigHome = process.env.XDG_CONFIG_HOME;
  const baseDir = xdgConfigHome
    ? expandHome(xdgConfigHome)
    : path.join(os.homedir(), ".config");
  return path.join(baseDir, "monzo-mcp", "tokens.json");
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): MonzoConfig {
  const tokenPath = env.MONZO_TOKEN_PATH
    ? expandHome(env.MONZO_TOKEN_PATH)
    : getDefaultTokenPath();

  return {
    apiBaseUrl: (env.MONZO_API_BASE_URL || MONZO_API_BASE_URL).replace(/\/+$/, ""),
    authBaseUrl: (env.MONZO_AUTH_BASE_URL || MONZO_AUTH_BASE_URL).replace(/\/+$/, ""),
    clientId: env.MONZO_CLIENT_ID || undefined,
    clientSecret: env.MONZO_CLIENT_SECRET || undefined,
    redirectUri: env.MONZO_REDIRECT_URI || DEFAULT_REDIRECT_URI,
    tokenPath,
    staticAccessToken: env.MONZO_ACCESS_TOKEN || undefined,
    defaultAccountId: env.MONZO_ACCOUNT_ID || undefined,
  };
}
