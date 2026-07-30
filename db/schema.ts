import { sql } from "drizzle-orm";
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  timezone: text("timezone").notNull().default("America/Vancouver"),
  displayCurrency: text("display_currency").notNull().default("CAD"),
  aiEnabled: integer("ai_enabled", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const plaidItems = sqliteTable(
  "plaid_items",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    plaidItemId: text("plaid_item_id").notNull(),
    institutionId: text("institution_id"),
    institutionName: text("institution_name").notNull(),
    institutionShort: text("institution_short").notNull(),
    accessTokenEncrypted: text("access_token_encrypted"),
    syncCursor: text("sync_cursor"),
    status: text("status").notNull().default("healthy"),
    lastSyncedAt: text("last_synced_at"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("plaid_items_user_item_unique").on(
      table.userId,
      table.plaidItemId,
    ),
    index("plaid_items_user_idx").on(table.userId),
  ],
);

export const accounts = sqliteTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    plaidItemId: text("plaid_item_id")
      .notNull()
      .references(() => plaidItems.id, { onDelete: "cascade" }),
    plaidAccountId: text("plaid_account_id").notNull(),
    institutionName: text("institution_name").notNull(),
    institutionShort: text("institution_short").notNull(),
    name: text("name").notNull(),
    mask: text("mask").notNull(),
    type: text("type").notNull(),
    balance: real("balance").notNull(),
    available: real("available"),
    currency: text("currency").notNull().default("CAD"),
    color: text("color").notNull().default("#346b55"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    lastSyncedAt: text("last_synced_at"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("accounts_user_plaid_unique").on(
      table.userId,
      table.plaidAccountId,
    ),
    index("accounts_user_idx").on(table.userId),
    index("accounts_item_idx").on(table.plaidItemId),
  ],
);

export const transactions = sqliteTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    plaidTransactionId: text("plaid_transaction_id").notNull(),
    pendingTransactionId: text("pending_transaction_id"),
    date: text("date").notNull(),
    authorizedDate: text("authorized_date"),
    merchant: text("merchant").notNull(),
    description: text("description").notNull(),
    category: text("category").notNull(),
    amount: real("amount").notNull(),
    status: text("status").notNull().default("posted"),
    excluded: integer("excluded", { mode: "boolean" }).notNull().default(false),
    logoText: text("logo_text").notNull(),
    logoColor: text("logo_color").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("transactions_user_plaid_unique").on(
      table.userId,
      table.plaidTransactionId,
    ),
    index("transactions_user_date_idx").on(table.userId, table.date),
    index("transactions_account_idx").on(table.accountId),
  ],
);

export const categoryOverrides = sqliteTable(
  "category_overrides",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionId: text("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    originalCategory: text("original_category").notNull(),
    selectedCategory: text("selected_category").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("category_overrides_transaction_unique").on(
      table.userId,
      table.transactionId,
    ),
  ],
);

export const aiInsights = sqliteTable(
  "ai_insights",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reportingMonth: text("reporting_month").notNull(),
    summaryHash: text("summary_hash").notNull(),
    payload: text("payload").notNull(),
    model: text("model").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("ai_insights_user_month_unique").on(
      table.userId,
      table.reportingMonth,
      table.summaryHash,
    ),
  ],
);

export const aiUsage = sqliteTable(
  "ai_usage",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    feature: text("feature").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    status: text("status").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("ai_usage_user_date_idx").on(table.userId, table.createdAt)],
);
