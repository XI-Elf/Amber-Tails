-- Arena (PvP 1×1, the The Tale port): one private row with battle requests, running duels, results and rated stats.
-- Only the game server reads and writes it (service_role + GAME_SERVER_SECRET); players see it through /api/arena,
-- which strips account keys. Battles are caught up by the API on every request (no background worker).
create table if not exists public.arena (
  id int primary key default 1 check (id = 1),
  state jsonb not null,
  version int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.arena enable row level security;
-- no policies: anon and authenticated can't read or write the table directly

create or replace function public.arena_load(p_secret text)
returns table(state jsonb, version int)
language plpgsql security definer set search_path = '' stable as $$
begin
  perform private.check_secret(p_secret);
  return query select a.state, a.version from public.arena a where a.id = 1;
end $$;

-- p_version = -1 creates the row; otherwise optimistic locking by version.
create or replace function public.arena_save(p_state jsonb, p_version int, p_secret text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_secret(p_secret);
  if p_version = -1 then
    insert into public.arena(id, state) values (1, p_state) on conflict (id) do nothing;
    return found;
  end if;
  update public.arena set state = p_state, version = version + 1, updated_at = now()
   where id = 1 and version = p_version;
  return found;
end $$;

-- /api/arena: 60 requests per minute per player (the page polls every 5 s during a duel).
create or replace function public.arena_rate(p_user uuid, p_secret text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_secret(p_secret);
  return private.rate_hit('arena:' || p_user::text, 60, 60);
end $$;

revoke all on function public.arena_load(text), public.arena_save(jsonb, int, text), public.arena_rate(uuid, text)
  from public, anon, authenticated;
grant execute on function public.arena_load(text), public.arena_save(jsonb, int, text), public.arena_rate(uuid, text)
  to service_role;
