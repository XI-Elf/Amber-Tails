create table public.heroes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 24),
  level int not null default 1,
  state jsonb not null,
  version int not null default 0,
  last_tick timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.heroes enable row level security;
create policy "heroes_select_own" on public.heroes
  for select to authenticated using ((select auth.uid()) = user_id);
