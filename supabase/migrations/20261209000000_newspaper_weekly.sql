-- A Wednesday edition covers the seven complete UTC days before it.
-- An edition exists only when the game has at least one eligible event.
create or replace function public.newspaper_issue(p_day date)
returns table(id bigint, occurred_at timestamptz, source text, hero_id uuid, hero_name text, body text, score int)
language sql security definer set search_path = '' stable as $$
  with ranked as (
    select e.*, row_number() over (partition by e.source order by e.score desc, e.occurred_at desc, e.id desc) as position
    from public.newspaper_events e
    where p_day between (now() at time zone 'UTC')::date - 365 and (now() at time zone 'UTC')::date
      and extract(isodow from p_day)::int = 3
      and e.occurred_at >= ((p_day - 7)::timestamp at time zone 'UTC')
      and e.occurred_at < (p_day::timestamp at time zone 'UTC')
      and (e.hero_id is null or exists(select 1 from public.heroes h where h.public_id = e.hero_id and h.profile_shared))
  )
  select e.id, e.occurred_at, e.source, e.hero_id, e.hero_name, e.body, e.score from ranked e
  where (e.source = 'world' and e.position <= 8) or (e.source = 'hero' and e.position <= 4)
  order by e.score desc, e.occurred_at desc, e.id desc;
$$;

create or replace function public.newspaper_days() returns table(day date, events bigint)
language sql security definer set search_path = '' stable as $$
  with eligible as (
    select e.source, e.occurred_at,
      (e.occurred_at at time zone 'UTC')::date as event_day
    from public.newspaper_events e
    where e.occurred_at >= now() - interval '365 days'
      and (e.hero_id is null or exists(select 1 from public.heroes h where h.public_id = e.hero_id and h.profile_shared))
  ), editions as (
    select source, event_day + case when extract(isodow from event_day)::int < 3
      then 3 - extract(isodow from event_day)::int
      else 10 - extract(isodow from event_day)::int end as day
    from eligible
  )
  select e.day, least(count(*) filter (where e.source = 'world'), 8)
              + least(count(*) filter (where e.source = 'hero'), 4) as events
  from editions e
  where e.day <= (now() at time zone 'UTC')::date
  group by e.day order by e.day desc limit 52;
$$;

create or replace function public.newspaper_hero_mentions(p_id uuid) returns table(day date, body text)
language sql security definer set search_path = '' stable as $$
  with dated as (
    select e.*, (e.occurred_at at time zone 'UTC')::date as event_day
    from public.newspaper_events e
    where e.occurred_at >= now() - interval '365 days'
      and (e.hero_id is null or exists(select 1 from public.heroes h where h.public_id = e.hero_id and h.profile_shared))
  ), editions as (
    select d.*, d.event_day + case when extract(isodow from d.event_day)::int < 3
      then 3 - extract(isodow from d.event_day)::int
      else 10 - extract(isodow from d.event_day)::int end as issue_day
    from dated d
  ), ranked as (
    select e.issue_day, e.body, e.hero_id,
      row_number() over (partition by e.issue_day, e.source order by e.score desc, e.occurred_at desc, e.id desc) as position
    from editions e
  )
  select r.issue_day, r.body from ranked r
  where r.position <= 4 and r.hero_id = p_id and r.issue_day <= (now() at time zone 'UTC')::date
  order by r.issue_day desc limit 20;
$$;
