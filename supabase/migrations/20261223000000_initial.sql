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
create function public.save_plaid_sync(
  p_user_id uuid,
  p_item_id text,
  p_transactions jsonb,
  p_removed text[],
  p_cursor text
) returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into public.transactions (
    id, user_id, account_id, plaid_transaction_id, pending_transaction_id,
    date, authorized_date, merchant, description, category, amount, status,
    excluded, logo_text, logo_color
  )
  select
    t.id, p_user_id, t.account_id, t.plaid_transaction_id,
    t.pending_transaction_id, t.date, t.authorized_date, t.merchant,
    t.description, t.category, t.amount, t.status, t.excluded, t.logo_text,
    t.logo_color
  from jsonb_to_recordset(p_transactions) as t (
    id text, account_id text, plaid_transaction_id text,
    pending_transaction_id text, date date, authorized_date date,
    merchant text, description text, category text, amount numeric,
    status text, excluded boolean, logo_text text, logo_color text
  )
  where exists (
    select 1 from public.accounts a
    where a.id = t.account_id and a.user_id = p_user_id
  )
  on conflict (id) do update set
    account_id = excluded.account_id,
    pending_transaction_id = excluded.pending_transaction_id,
    date = excluded.date,
    authorized_date = excluded.authorized_date,
    merchant = excluded.merchant,
    description = excluded.description,
    category = excluded.category,
    amount = excluded.amount,
    status = excluded.status,
    excluded = excluded.excluded,
    logo_text = excluded.logo_text,
    logo_color = excluded.logo_color,
    updated_at = now()
  where public.transactions.user_id = p_user_id;

  delete from public.transactions
  where user_id = p_user_id and plaid_transaction_id = any (p_removed);

  update public.plaid_items
  set sync_cursor = p_cursor, status = 'healthy',
      last_synced_at = now(), updated_at = now()
  where id = p_item_id and user_id = p_user_id;
end;
$$;

-- Changes a category and remembers it for later syncs. False when the
-- transaction does not exist or belongs to someone else.
create function public.set_transaction_category(
  p_user_id uuid,
  p_transaction_id text,
  p_category text
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_original text;
begin
  select category into v_original
  from public.transactions
  where id = p_transaction_id and user_id = p_user_id
  for update;
  if not found then
    return false;
  end if;

  insert into public.category_overrides (
    user_id, transaction_id, original_category, selected_category
  )
  values (p_user_id, p_transaction_id, v_original, p_category)
  on conflict (user_id, transaction_id) do update
    set selected_category = excluded.selected_category, updated_at = now();

  update public.transactions
  set category = p_category, updated_at = now()
  where id = p_transaction_id and user_id = p_user_id;
  return true;
end;
$$;

alter table public.profiles enable row level security;
alter table public.plaid_items enable row level security;
alter table public.accounts enable row level security;
alter table public.transactions enable row level security;
alter table public.category_overrides enable row level security;
alter table public.ai_usage enable row level security;

revoke all on
  public.profiles, public.plaid_items, public.accounts, public.transactions,
  public.category_overrides, public.ai_usage
from anon, authenticated;
grant select, insert, update, delete on
  public.profiles, public.plaid_items, public.accounts, public.transactions,
  public.category_overrides, public.ai_usage
to service_role;

revoke all on function
  public.save_plaid_sync(uuid, text, jsonb, text[], text),
  public.set_transaction_category(uuid, text, text)
from public, anon, authenticated;
grant execute on function
  public.save_plaid_sync(uuid, text, jsonb, text[], text),
  public.set_transaction_category(uuid, text, text)
to service_role;

commit;
