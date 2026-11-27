-- Secret-gated RPCs: only the Vercel function (GAME_SERVER_SECRET) can write heroes.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.config (key text primary key, value text not null);
insert into private.config(key, value)
  values ('game_secret', encode(extensions.gen_random_bytes(32), 'hex'))
  on conflict (key) do nothing;

create or replace function private.check_secret(p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_secret is null or p_secret <> (select value from private.config where key = 'game_secret') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;

create or replace function public.game_load(p_user uuid, p_secret text)
returns table(state jsonb, version int, last_tick timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_secret(p_secret);
  return query select h.state, h.version, h.last_tick from public.heroes h where h.user_id = p_user;
end $$;

create or replace function public.game_create(p_user uuid, p_name text, p_state jsonb, p_secret text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_secret(p_secret);
  insert into public.heroes(user_id, name, level, state, last_tick)
    values (p_user, p_name, 1, p_state, now())
    on conflict (user_id) do nothing;
  return found;
end $$;

create or replace function public.game_save(p_user uuid, p_state jsonb, p_level int, p_last_tick timestamptz, p_version int, p_secret text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_secret(p_secret);
  update public.heroes
     set state = p_state, level = p_level, last_tick = p_last_tick,
         version = version + 1, updated_at = now()
   where user_id = p_user and version = p_version;
  return found;
end $$;

create or replace function public.leaderboard(p_limit int default 20)
returns table(name text, level int)
language sql security definer set search_path = '' stable as $$
  select h.name, h.level from public.heroes h order by h.level desc, h.created_at asc limit least(p_limit, 100);
$$;

revoke all on function public.game_load(uuid, text), public.game_create(uuid, text, jsonb, text),
  public.game_save(uuid, jsonb, int, timestamptz, int, text) from public;
grant execute on function public.game_load(uuid, text), public.game_create(uuid, text, jsonb, text),
  public.game_save(uuid, jsonb, int, timestamptz, int, text) to anon, authenticated;
revoke all on function private.check_secret(text) from public;
grant execute on function public.leaderboard(int) to anon, authenticated;
