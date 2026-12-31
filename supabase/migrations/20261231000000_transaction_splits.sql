-- Expenses shared with other people, such as groceries split with roommates.
-- Like the other tables, only the server can reach it.
begin;

create table public.transaction_splits (
  user_id uuid not null references public.profiles (id) on delete cascade,
  transaction_id text not null references public.transactions (id) on delete cascade,
  -- How many people share it equally, the user included. 1 means it isn't split.
  people integer check (people between 1 and 20),
  -- Or the user's own part, when it isn't shared equally.
  my_share numeric check (my_share >= 0),
  -- Also covers the merchant's other payments.
  always boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, transaction_id),
  check (num_nonnulls(people, my_share) = 1),
  check (people is not null or not always)
);
create index transaction_splits_transaction_idx
  on public.transaction_splits (transaction_id);

-- A pending purchase is replaced by a new transaction once it settles. This
-- keeps its split, and runs before the sync deletes the pending one.
create function public.keep_pending_split() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.transaction_splits (
    user_id, transaction_id, people, my_share, always
  )
  select new.user_id, new.id, s.people, s.my_share, s.always
  from public.transactions t
  join public.transaction_splits s
    on s.transaction_id = t.id and s.user_id = t.user_id
  where t.user_id = new.user_id
    and t.plaid_transaction_id = new.pending_transaction_id
  on conflict (user_id, transaction_id) do nothing;
  return null;
end;
$$;

create trigger keep_pending_split
after insert on public.transactions
for each row when (new.pending_transaction_id is not null)
execute function public.keep_pending_split();

alter table public.transaction_splits enable row level security;
revoke all on public.transaction_splits from anon, authenticated;
grant select, insert, update, delete on public.transaction_splits to service_role;
revoke all on function public.keep_pending_split() from public, anon, authenticated;
grant execute on function public.keep_pending_split() to service_role;

commit;
