-- Shared world of Amber Tails (stage 2 of the The Tale port): one row with the mutable state of
-- cities, Masters' power, economy and temporary effects. Static map data lives in api/_lib/world_data.ts.
create table if not exists public.world (
  id int primary key default 1 check (id = 1),
  state jsonb not null,
  version int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.world enable row level security;
-- The world is public: anyone may read it (the map page shows it without login).
drop policy if exists "world_select_all" on public.world;
create policy "world_select_all" on public.world for select to anon, authenticated using (true);

create or replace function public.world_load()
returns table(state jsonb, version int)
language sql security definer set search_path = '' stable as $$
  select w.state, w.version from public.world w where w.id = 1;
$$;

-- Writes only by the game server (GAME_SERVER_SECRET), optimistic locking by version; p_version = -1 creates the row.
create or replace function public.world_save(p_state jsonb, p_version int, p_secret text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_secret(p_secret);
  if p_version = -1 then
    insert into public.world(id, state) values (1, p_state) on conflict (id) do nothing;
    return found;
  end if;
  update public.world set state = p_state, version = version + 1, updated_at = now()
   where id = 1 and version = p_version;
  return found;
end $$;

revoke all on function public.world_load(), public.world_save(jsonb, int, text) from public;
grant execute on function public.world_load() to anon, authenticated, service_role;
grant execute on function public.world_save(jsonb, int, text) to anon, authenticated, service_role;
