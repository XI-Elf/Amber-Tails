-- Rate limits for signup and /api/game, and tighter RPC grants.
create table if not exists private.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits int not null
);

-- Fixed-window counter. Returns true while the key is within p_max hits per p_window_sec.
create or replace function private.rate_hit(p_key text, p_window_sec int, p_max int)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_hits int;
begin
  insert into private.rate_limits as r(key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when r.window_start < now() - make_interval(secs => p_window_sec) then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_sec) then now() else r.window_start end
  returning hits into v_hits;
  if random() < 0.01 then
    delete from private.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_hits <= p_max;
end $$;
revoke all on function private.rate_hit(text, int, int) from public, anon, authenticated;

-- /api/game: 30 requests per minute per player (a tick is 15 s, so normal play uses ~4-10).
create or replace function public.game_rate(p_user uuid, p_secret text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_secret(p_secret);
  return private.rate_hit('game:' || p_user::text, 60, 30);
end $$;

-- Signup edge function (service_role only): 3 accounts per IP per hour, 60 per hour in total.
create or replace function public.signup_rate(p_ip text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.rate_hit('signup-ip:' || coalesce(p_ip, '?'), 3600, 3) then return false; end if;
  return private.rate_hit('signup-all', 3600, 60);
end $$;

grant execute on function public.game_rate(uuid, text) to authenticated, service_role;
revoke all on function public.game_rate(uuid, text) from public, anon;
revoke all on function public.signup_rate(text) from public, anon, authenticated;
grant execute on function public.signup_rate(text) to service_role;
