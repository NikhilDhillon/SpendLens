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

commit;
