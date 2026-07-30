declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    AI_GATEWAY_API_KEY?: string;
    PLAID_CLIENT_ID?: string;
    PLAID_SECRET?: string;
    PLAID_ENV?: "sandbox";
    PLAID_WEBHOOK_URL?: string;
    TOKEN_ENCRYPTION_KEY?: string;
  }
}
