-- One monthly budget per person, with the fixed expenses they confirmed.
-- Like the other tables, only the server can reach it.
begin;

create table public.budgets (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  amount numeric not null check (amount > 0),
  fixed_expenses jsonb not null default '[]'::jsonb
    check (jsonb_typeof(fixed_expenses) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.budgets enable row level security;
revoke all on public.budgets from anon, authenticated;
grant select, insert, update, delete on public.budgets to service_role;

commit;
