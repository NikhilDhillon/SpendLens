declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    SUPABASE_URL?: string;
    SUPABASE_SECRET_KEY?: string;
    AI_GATEWAY_API_KEY?: string;
    PLAID_CLIENT_ID?: string;
    PLAID_SECRET?: string;
    PLAID_ENV?: string;
    PLAID_WEBHOOK_URL?: string;
    TOKEN_ENCRYPTION_KEY?: string;
  }
}
