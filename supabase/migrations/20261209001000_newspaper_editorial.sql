-- A weekly issue is public only after the editors review its facts and layout.
create table public.newspaper_editions (
  day date primary key,
  headline text not null check (char_length(headline) between 8 and 140),
  lead text not null check (char_length(lead) between 40 and 4000),
  image_path text,
  image_caption text not null default '' check (char_length(image_caption) <= 220),
  monochrome boolean not null default false,
  status text not null default 'draft' check (status in ('draft','published')),
  editor_id uuid not null references auth.users(id),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  check (extract(isodow from day)::int = 3),
  check (image_path is null or image_path ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f-]{36}[.](jpg|png|webp)$')
);
alter table public.newspaper_editions enable row level security;
revoke all on public.newspaper_editions from public, anon, authenticated;
grant select on public.newspaper_editions to anon, authenticated;
create policy newspaper_edition_anon on public.newspaper_editions for select to anon
using (status = 'published');
create policy newspaper_edition_authenticated on public.newspaper_editions for select to authenticated
using (status = 'published' or (select public.site_role()) in ('admin','moderator'));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('newspaper-art','newspaper-art',true,4194304,array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy newspaper_art_insert on storage.objects for insert to authenticated
with check (bucket_id = 'newspaper-art'
  and name ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f-]{36}[.](jpg|png|webp)$'
  and (select public.site_role()) in ('admin','moderator'));
create policy newspaper_art_delete on storage.objects for delete to authenticated
using (bucket_id = 'newspaper-art' and (select public.site_role()) in ('admin','moderator')
  and not exists (select 1 from public.newspaper_editions e where e.image_path = storage.objects.name and e.status = 'published'));

create function public.save_newspaper_edition(p_day date, p_headline text, p_lead text, p_image_path text,
  p_image_caption text, p_monochrome boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select public.site_role()) not in ('admin','moderator') then raise exception 'not permitted' using errcode = '42501'; end if;
  if p_day is null or extract(isodow from p_day)::int <> 3 or p_day > (now() at time zone 'UTC')::date
    then raise exception 'invalid issue date'; end if;
  if not exists(select 1 from public.newspaper_events e
    where e.occurred_at >= ((p_day - 7)::timestamp at time zone 'UTC')
      and e.occurred_at < (p_day::timestamp at time zone 'UTC')
      and (e.hero_id is null or exists(select 1 from public.heroes h where h.public_id = e.hero_id and h.profile_shared)))
    then raise exception 'no eligible events'; end if;
  if p_image_path is not null and
    (p_image_path !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f-]{36}[.](jpg|png|webp)$'
      or split_part(p_image_path,'/',1) <> p_day::text
      or not exists(select 1 from storage.objects where bucket_id = 'newspaper-art' and name = p_image_path))
    then raise exception 'invalid image'; end if;
  insert into public.newspaper_editions(day,headline,lead,image_path,image_caption,monochrome,editor_id)
  values (p_day,btrim(p_headline),btrim(p_lead),p_image_path,btrim(coalesce(p_image_caption,'')),
    coalesce(p_monochrome,false) or (coalesce(p_headline,'') || ' ' || coalesce(p_lead,'')) ~* 'катастроф|погиб|смерт|умер|гибел',
    (select auth.uid()))
  on conflict (day) do update set headline = excluded.headline, lead = excluded.lead,
    image_path = excluded.image_path, image_caption = excluded.image_caption,
    monochrome = excluded.monochrome, editor_id = excluded.editor_id
  where newspaper_editions.status = 'draft';
  if not found then raise exception 'published edition is immutable'; end if;
  return true;
end;
$$;
revoke all on function public.save_newspaper_edition(date,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.save_newspaper_edition(date,text,text,text,text,boolean) to authenticated;

create function public.publish_newspaper_edition(p_day date) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select public.site_role()) not in ('admin','moderator') then raise exception 'not permitted' using errcode = '42501'; end if;
  update public.newspaper_editions set status = 'published', published_at = now()
  where day = p_day and status = 'draft' and image_path is not null
    and day <= (now() at time zone 'UTC')::date;
  if not found then raise exception 'draft not found'; end if;
  return true;
end;
$$;
revoke all on function public.publish_newspaper_edition(date) from public,anon,authenticated;
grant execute on function public.publish_newspaper_edition(date) to authenticated;

-- Reuse the event-based calendar for editorial candidates.
create function public.newspaper_days_raw() returns table(day date, events bigint)
language sql security definer set search_path = '' stable as $$
  with eligible as (
    select e.source, (e.occurred_at at time zone 'UTC')::date as event_day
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
  from editions e where e.day <= (now() at time zone 'UTC')::date
  group by e.day order by e.day desc limit 52;
$$;
revoke all on function public.newspaper_days_raw() from public,anon,authenticated;
-- SQL functions called by another security-definer function execute as its owner.
create function public.newspaper_candidates() returns table(day date, events bigint)
language sql security definer set search_path = '' stable as $$
  select d.day, d.events from public.newspaper_days_raw() d
  where (select public.site_role()) in ('admin','moderator');
$$;
revoke all on function public.newspaper_candidates() from public,anon,authenticated;
grant execute on function public.newspaper_candidates() to authenticated;

create or replace function public.newspaper_days() returns table(day date, events bigint)
language sql security definer set search_path = '' stable as $$
  select e.day, d.events from public.newspaper_editions e
  join public.newspaper_days_raw() d on d.day = e.day
  where e.status = 'published' order by e.day desc limit 52;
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
  join public.newspaper_editions n on n.day = r.issue_day and n.status = 'published'
  where r.position <= 4 and r.hero_id = p_id
  order by r.issue_day desc limit 20;
$$;
