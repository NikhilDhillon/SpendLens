// Matches supabase/migrations. Regenerate or edit this when the tables change.
import type { FixedExpense } from "@/lib/budget";

type Table<Row, Defaulted extends keyof Row> = {
  Row: Row;
  Insert: Omit<Row, Defaulted> & Partial<Pick<Row, Defaulted>>;
  Update: Partial<Row>;
  Relationships: [];
};

type Timestamps = { created_at: string; updated_at: string };

export type Database = {
  public: {
    Tables: {
      profiles: Table<
        {
          id: string;
          display_name: string;
          timezone: string;
          display_currency: string;
          ai_enabled: boolean;
        } & Timestamps,
        | "timezone"
        | "display_currency"
        | "ai_enabled"
        | "created_at"
        | "updated_at"
      >;
      plaid_items: Table<
        {
          id: string;
          user_id: string;
          plaid_item_id: string;
          institution_id: string | null;
          institution_name: string;
          institution_short: string;
          access_token_encrypted: string | null;
          sync_cursor: string | null;
          status: string;
          last_synced_at: string | null;
        } & Timestamps,
        | "institution_id"
        | "access_token_encrypted"
        | "sync_cursor"
        | "status"
        | "last_synced_at"
        | "created_at"
        | "updated_at"
      >;
      accounts: Table<
        {
          id: string;
          user_id: string;
          plaid_item_id: string;
          plaid_account_id: string;
          institution_name: string;
          institution_short: string;
          name: string;
          mask: string;
          type: string;
          balance: number;
          available: number | null;
          currency: string;
          color: string;
          active: boolean;
          last_synced_at: string | null;
        } & Timestamps,
        | "available"
        | "currency"
        | "color"
        | "active"
        | "last_synced_at"
        | "created_at"
        | "updated_at"
      >;
      transactions: Table<
        {
          id: string;
          user_id: string;
          account_id: string;
          plaid_transaction_id: string;
          pending_transaction_id: string | null;
          date: string;
          authorized_date: string | null;
          merchant: string;
          description: string;
          category: string;
          amount: number;
          status: string;
          excluded: boolean;
          logo_text: string;
          logo_color: string;
        } & Timestamps,
        | "pending_transaction_id"
        | "authorized_date"
        | "status"
        | "excluded"
        | "created_at"
        | "updated_at"
      >;
      category_overrides: Table<
        {
          user_id: string;
          transaction_id: string;
          original_category: string;
          selected_category: string;
        } & Timestamps,
        "created_at" | "updated_at"
      >;
      transaction_splits: Table<
        {
          user_id: string;
          transaction_id: string;
          people: number | null;
          my_share: number | null;
          always: boolean;
        } & Timestamps,
        "people" | "my_share" | "always" | "created_at" | "updated_at"
      >;
      paid_for_me: Table<
        {
          id: string;
          user_id: string;
          date: string;
          merchant: string;
          category: string;
          amount: number;
          paid_by: string;
        } & Timestamps,
        "id" | "created_at" | "updated_at"
      >;
      budgets: Table<
        {
          user_id: string;
          amount: number;
          fixed_expenses: FixedExpense[];
        } & Timestamps,
        "created_at" | "updated_at"
      >;
      ai_usage: Table<
        {
          id: string;
          user_id: string;
          feature: string;
          model: string;
          input_tokens: number;
          output_tokens: number;
          status: string;
          created_at: string;
        },
        "id" | "input_tokens" | "output_tokens" | "created_at"
      >;
    };
    Views: Record<never, never>;
    Functions: {
      save_plaid_sync: {
        Args: {
          p_user_id: string;
          p_item_id: string;
          p_transactions: SyncedTransaction[];
          p_removed: string[];
          p_cursor: string | null;
        };
        Returns: undefined;
      };
      set_transaction_category: {
        Args: {
          p_user_id: string;
          p_transaction_id: string;
          p_category: string;
        };
        Returns: boolean;
      };
    };
  };
};

export type Row<Name extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][Name]["Row"];

export type SyncedTransaction = Omit<
  Row<"transactions">,
  "user_id" | "created_at" | "updated_at"
>;
