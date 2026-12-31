-- Expenses someone else paid for the user, such as a friend covering dinner.
-- They have no bank account, so they stay when a bank is disconnected.
-- Like the other tables, only the server can reach it.
begin;

create table public.paid_for_me (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  date date not null,
  merchant text not null check (char_length(merchant) between 1 and 80),
  category text not null,
  -- The user's own part, as a positive amount.
  amount numeric not null check (amount > 0),
  paid_by text not null check (char_length(paid_by) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index paid_for_me_user_date_idx
  on public.paid_for_me (user_id, date desc, id);

alter table public.paid_for_me enable row level security;
revoke all on public.paid_for_me from anon, authenticated;
grant select, insert, update, delete on public.paid_for_me to service_role;

commit;
