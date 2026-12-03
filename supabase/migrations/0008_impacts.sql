-- Influence journal («Влияние»), ported from The Tale's tt_impacts service: every quest or card that changes the power of
-- a Master, a city or an emissary leaves a record — who (hero), on whom, what kind, how much, in which game hour.
-- The world row keeps the running totals (fast to read); this table keeps the history, the Masters' inner circles
-- (ratings of heroes by their decayed impact, The Tale: get_impacters_ratings) and the per-day limits of a hero.
-- Private: only the game server (service_role + GAME_SERVER_SECRET) reads and writes; players see it through
-- /api/influence, which never returns account keys.
create table if not exists public.impacts (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  turn int not null,                       -- game hour (epoch ms / 3 600 000)
  kind smallint not null,                  -- 0 inner circle («ближний круг»), 1 outer circle («народ»), 5 emissary power
  actor text not null,                     -- hero's member key (salted hash of the account, as in guilds)
  actor_name text not null,                -- hero's name at that moment
  target_type smallint not null,           -- 1 place, 2 person (Master), 3 emissary
  target int not null,
  amount int not null,                     -- power that reached the world (after limits)
  requested int not null,                  -- power the hero brought before the daily limit
  source text not null default 'quest',    -- quest | partner | concurrent | card
  transaction uuid not null
);
create index if not exists impacts_target_idx on public.impacts (target_type, target, created_at desc);
create index if not exists impacts_actor_idx on public.impacts (actor, created_at desc);
create index if not exists impacts_created_idx on public.impacts (created_at desc);
alter table public.impacts enable row level security;
-- no policies: anon and authenticated can't touch the table directly

-- Write a batch of records (one transaction of the game server). Records older than the power history (6 weeks) are
-- dropped: their power has faded to 1% by then (The Tale: POWER_HISTORY_WEEKS).
create or replace function public.impacts_add(p_rows jsonb, p_secret text)
returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform private.check_secret(p_secret);
  insert into public.impacts(turn, kind, actor, actor_name, target_type, target, amount, requested, source, transaction)
  select r.turn, r.kind, left(r.actor, 64), left(r.actor_name, 64), r.target_type, r.target, r.amount, r.requested,
         left(coalesce(r.source, 'quest'), 16), r.transaction
    from jsonb_to_recordset(p_rows) as r(turn int, kind smallint, actor text, actor_name text, target_type smallint,
                                         target int, amount int, requested int, source text, transaction uuid);
  get diagnostics n = row_count;
  delete from public.impacts where created_at < now() - interval '42 days';
  return n;
end $$;

-- History page: last records, filtered by target and/or actor and kind (The Tale: get_last_power_impacts, up to 1000).
create or replace function public.impacts_history(p_secret text, p_target_type smallint default null, p_target int default null,
  p_actor text default null, p_kind smallint default null, p_limit int default 200)
returns table(id bigint, created_at timestamptz, turn int, kind smallint, actor text, actor_name text,
              target_type smallint, target int, amount int, requested int, source text)
language plpgsql security definer set search_path = '' stable as $$
begin
  perform private.check_secret(p_secret);
  return query
    select i.id, i.created_at, i.turn, i.kind, i.actor, i.actor_name, i.target_type, i.target, i.amount, i.requested, i.source
      from public.impacts i
     where (p_target_type is null or (i.target_type = p_target_type and (p_target is null or i.target = p_target)))
       and (p_actor is null or i.actor = p_actor)
       and (p_kind is null or i.kind = p_kind)
     order by i.created_at desc, i.id desc
     limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end $$;

-- Ratings of heroes by impact on targets, power fading to 1% over 6 weeks like the world's totals
-- (The Tale: personal_impacts scaled by POWER_REDUCE_FRACTION every hour). Used for inner circles and the hero's page.
create or replace function public.impacts_ratings(p_secret text, p_target_type smallint, p_kind smallint default 0)
returns table(target int, actor text, actor_name text, amount double precision)
language plpgsql security definer set search_path = '' stable as $$
begin
  perform private.check_secret(p_secret);
  return query
    select i.target, i.actor, (array_agg(i.actor_name order by i.created_at desc))[1],
           sum(i.amount * power(0.01, extract(epoch from now() - i.created_at) / (42 * 24 * 3600.0)))::double precision
      from public.impacts i
     where i.target_type = p_target_type and i.kind = p_kind and i.created_at > now() - interval '42 days'
     group by i.target, i.actor;
end $$;

-- Daily limit: power an actor has brought to each city over the last 24 hours (quests for its Masters count too,
-- since each of them also lands on the city), by absolute value and before the limit.
create or replace function public.impacts_spent(p_secret text, p_actor text)
returns table(target int, spent bigint)
language plpgsql security definer set search_path = '' stable as $$
begin
  perform private.check_secret(p_secret);
  return query
    select i.target, sum(abs(i.requested))::bigint
      from public.impacts i
     where i.actor = p_actor and i.kind = 1 and i.target_type = 1 and i.source = 'quest'
       and i.created_at > now() - interval '24 hours'
     group by i.target;
end $$;

revoke all on function public.impacts_add(jsonb, text), public.impacts_history(text, smallint, int, text, smallint, int),
  public.impacts_ratings(text, smallint, smallint), public.impacts_spent(text, text) from public, anon, authenticated;
grant execute on function public.impacts_add(jsonb, text), public.impacts_history(text, smallint, int, text, smallint, int),
  public.impacts_ratings(text, smallint, smallint), public.impacts_spent(text, text) to service_role;
