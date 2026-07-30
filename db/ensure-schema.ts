import { env } from "cloudflare:workers";

let schemaReady: Promise<void> | null = null;

const statements = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY NOT NULL,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    timezone TEXT NOT NULL DEFAULT 'America/Vancouver',
    display_currency TEXT NOT NULL DEFAULT 'CAD',
    ai_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS plaid_items (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plaid_item_id TEXT NOT NULL,
    institution_id TEXT,
    institution_name TEXT NOT NULL,
    institution_short TEXT NOT NULL,
    access_token_encrypted TEXT,
    sync_cursor TEXT,
    status TEXT NOT NULL DEFAULT 'healthy',
    last_synced_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS plaid_items_user_item_unique
    ON plaid_items (user_id, plaid_item_id)`,
  `CREATE INDEX IF NOT EXISTS plaid_items_user_idx
    ON plaid_items (user_id)`,
  `CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plaid_item_id TEXT NOT NULL REFERENCES plaid_items(id) ON DELETE CASCADE,
    plaid_account_id TEXT NOT NULL,
    institution_name TEXT NOT NULL,
    institution_short TEXT NOT NULL,
    name TEXT NOT NULL,
    mask TEXT NOT NULL,
    type TEXT NOT NULL,
    balance REAL NOT NULL,
    available REAL,
    currency TEXT NOT NULL DEFAULT 'CAD',
    color TEXT NOT NULL DEFAULT '#346b55',
    active INTEGER NOT NULL DEFAULT 1,
    last_synced_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS accounts_user_plaid_unique
    ON accounts (user_id, plaid_account_id)`,
  `CREATE INDEX IF NOT EXISTS accounts_user_idx
    ON accounts (user_id)`,
  `CREATE INDEX IF NOT EXISTS accounts_item_idx
    ON accounts (plaid_item_id)`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    plaid_transaction_id TEXT NOT NULL,
    pending_transaction_id TEXT,
    date TEXT NOT NULL,
    authorized_date TEXT,
    merchant TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    amount REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'posted',
    excluded INTEGER NOT NULL DEFAULT 0,
    logo_text TEXT NOT NULL,
    logo_color TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS transactions_user_plaid_unique
    ON transactions (user_id, plaid_transaction_id)`,
  `CREATE INDEX IF NOT EXISTS transactions_user_date_idx
    ON transactions (user_id, date)`,
  `CREATE INDEX IF NOT EXISTS transactions_account_idx
    ON transactions (account_id)`,
  `CREATE TABLE IF NOT EXISTS category_overrides (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    original_category TEXT NOT NULL,
    selected_category TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS category_overrides_transaction_unique
    ON category_overrides (user_id, transaction_id)`,
  `CREATE TABLE IF NOT EXISTS ai_insights (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reporting_month TEXT NOT NULL,
    summary_hash TEXT NOT NULL,
    payload TEXT NOT NULL,
    model TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ai_insights_user_month_unique
    ON ai_insights (user_id, reporting_month, summary_hash)`,
  `CREATE TABLE IF NOT EXISTS ai_usage (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    feature TEXT NOT NULL,
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS ai_usage_user_date_idx
    ON ai_usage (user_id, created_at)`,
];

export function ensureSchema() {
  if (!schemaReady) {
    schemaReady = env.DB.batch(
      statements.map((statement) => env.DB.prepare(statement)),
    ).then(() => undefined);
  }

  return schemaReady;
}
