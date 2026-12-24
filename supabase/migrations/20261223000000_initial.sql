-- SpendLens tables for Supabase. Run once: Dashboard > SQL Editor > New query.
--
-- Only the SpendLens server reads these tables, with the project's secret key.
-- Row Level Security is on with no policies, and the public roles have no
-- grants, so nobody can reach them directly with a publishable key.

begin;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  timezone text not null default 'America/Vancouver',
  display_currency text not null default 'CAD',
  ai_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.plaid_items (
  id text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  plaid_item_id text not null,
  institution_id text,
  institution_name text not null,
  institution_short text not null,
  access_token_encrypted text,
  sync_cursor text,
  status text not null default 'healthy',
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, plaid_item_id)
);

create table public.accounts (
  id text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  plaid_item_id text not null references public.plaid_items (id) on delete cascade,
  plaid_account_id text not null,
  institution_name text not null,
  institution_short text not null,
  name text not null,
  mask text not null,
  type text not null,
  balance numeric not null,
  available numeric,
  currency text not null default 'CAD',
  color text not null default '#346b55',
  active boolean not null default true,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, plaid_account_id)
);
create index accounts_item_idx on public.accounts (plaid_item_id);

create table public.transactions (
  id text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  account_id text not null references public.accounts (id) on delete cascade,
  plaid_transaction_id text not null,
  pending_transaction_id text,
  date date not null,
  authorized_date date,
  merchant text not null,
  description text not null,
  category text not null,
  amount numeric not null,
  status text not null default 'posted',
  excluded boolean not null default false,
  logo_text text not null,
  logo_color text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, plaid_transaction_id)
);
create index transactions_user_date_idx on public.transactions (user_id, date desc, id);
create index transactions_account_idx on public.transactions (account_id);

create table public.category_overrides (
  user_id uuid not null references public.profiles (id) on delete cascade,
  transaction_id text not null references public.transactions (id) on delete cascade,
  original_category text not null,
  selected_category text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, transaction_id)
);
create index category_overrides_transaction_idx on public.category_overrides (transaction_id);

create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  feature text not null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  status text not null,
  created_at timestamptz not null default now()
);
create index ai_usage_user_date_idx on public.ai_usage (user_id, created_at);

-- Saves one bank sync. A function call is one database transaction, so the
-- cursor only moves on if every change before it was saved.
commit;
