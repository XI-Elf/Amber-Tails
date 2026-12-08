-- Site roles are bound to auth user IDs, never to an unverified email claim.
create table public.site_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'moderator')),
  granted_at timestamptz not null default now()
);
alter table public.site_roles enable row level security;
revoke all on public.site_roles from public, anon, authenticated;
insert into public.site_roles(user_id, role)
select id, 'admin' from auth.users
where lower(email) = 'mushroomelf2826@gmail.com' and email_confirmed_at is not null;

create function public.site_role() returns text language sql security definer
set search_path = '' stable as $$
  select coalesce((select role from public.site_roles where user_id = (select auth.uid())), 'player');
$$;
revoke all on function public.site_role() from public, anon, authenticated;
grant execute on function public.site_role() to authenticated;

create function public.manage_moderator(p_email text, p_enabled boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare target_id uuid;
begin
  if (select public.site_role()) <> 'admin' then raise exception 'not permitted' using errcode = '42501'; end if;
  select id into target_id from auth.users
  where lower(email) = lower(btrim(p_email)) and email_confirmed_at is not null;
  if target_id is null then raise exception 'confirmed account not found'; end if;
  if target_id = (select auth.uid()) then raise exception 'cannot change own role'; end if;
  if exists(select 1 from public.site_roles where user_id = target_id and role = 'admin')
    then raise exception 'cannot change admin'; end if;
  if p_enabled then insert into public.site_roles(user_id, role) values (target_id, 'moderator')
    on conflict (user_id) do update set role = 'moderator';
  else delete from public.site_roles where user_id = target_id and role = 'moderator'; end if;
  return true;
end;
$$;
revoke all on function public.manage_moderator(text, boolean) from public, anon, authenticated;
grant execute on function public.manage_moderator(text, boolean) to authenticated;

create function public.list_moderators() returns table(email text, granted_at timestamptz)
language sql security definer set search_path = '' stable as $$
  select u.email::text, r.granted_at from public.site_roles r
  join auth.users u on u.id = r.user_id
  where (select public.site_role()) = 'admin' and r.role = 'moderator'
  order by r.granted_at desc;
$$;
revoke all on function public.list_moderators() from public, anon, authenticated;
grant execute on function public.list_moderators() to authenticated;

alter table public.heroes add column profile_description text not null default ''
  check (char_length(profile_description) <= 2000);
alter table public.heroes add column portrait_path text;
alter table public.heroes add column profile_hidden boolean not null default false;
alter table public.encyclopedia_notes add column moderation_status text not null default 'published'
  check (moderation_status in ('published','pending','rejected'));
alter table public.encyclopedia_notes alter column moderation_status set default 'pending';

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('hero-portraits', 'hero-portraits', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy hero_portraits_read on storage.objects for select to anon, authenticated
using (bucket_id = 'hero-portraits' and exists (
  select 1 from public.heroes h where h.public_id::text = split_part(storage.objects.name, '/', 1)
  and (h.user_id = (select auth.uid()) or (h.profile_shared and not h.profile_hidden))));
create policy hero_portraits_insert on storage.objects for insert to authenticated
with check (bucket_id = 'hero-portraits' and name ~ '^[0-9a-f-]{36}/portrait[.](jpg|png|webp)$'
  and exists (select 1 from public.heroes h where h.public_id::text = split_part(storage.objects.name, '/', 1)
  and h.user_id = (select auth.uid())));
create policy hero_portraits_update on storage.objects for update to authenticated
using (bucket_id = 'hero-portraits' and exists (
  select 1 from public.heroes h where h.public_id::text = split_part(storage.objects.name, '/', 1)
  and h.user_id = (select auth.uid())))
with check (bucket_id = 'hero-portraits' and exists (
  select 1 from public.heroes h where h.public_id::text = split_part(storage.objects.name, '/', 1)
  and h.user_id = (select auth.uid())));
create policy hero_portraits_delete on storage.objects for delete to authenticated
using (bucket_id = 'hero-portraits' and exists (
  select 1 from public.heroes h where h.public_id::text = split_part(storage.objects.name, '/', 1)
  and (h.user_id = (select auth.uid()) or (select public.site_role()) in ('admin','moderator'))));

create function public.set_hero_profile(p_description text, p_portrait_path text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_description is null or char_length(p_description) > 2000 then raise exception 'description too long'; end if;
  if p_portrait_path is not null and not exists (
    select 1 from public.heroes h join storage.objects o
      on o.bucket_id = 'hero-portraits' and o.name = p_portrait_path
    where h.user_id = (select auth.uid()) and p_portrait_path like h.public_id::text || '/portrait.%')
    then raise exception 'portrait not uploaded'; end if;
  update public.heroes set profile_description = p_description, portrait_path = p_portrait_path
  where user_id = (select auth.uid());
  return found;
end;
$$;
revoke all on function public.set_hero_profile(text, text) from public, anon, authenticated;
grant execute on function public.set_hero_profile(text, text) to authenticated;

drop function public.public_hero_dossier(text, uuid);
create function public.public_hero_dossier(p_name text default null, p_id uuid default null)
returns table(id uuid, name text, level int, race text, gender text, archetype text, hero_class text,
              hp int, max_hp int, kills int, quests int, deaths int, gold int,
              arena_wins int, arena_battles int, collection_count int, town text,
              equipment jsonb, abilities jsonb, companion jsonb, chronicle jsonb,
              is_mine boolean, shared boolean, updated_at timestamptz,
              description text, portrait text)
language sql security definer set search_path = '' stable as $$
  select h.public_id, h.name, h.level, h.state ->> 'race', h.state ->> 'gender',
         h.state ->> 'archetype', h.state ->> 'heroClass',
         floor((h.state ->> 'hp')::numeric)::int, floor((h.state ->> 'maxHp')::numeric)::int,
         coalesce((h.state #>> '{stats,kills}')::int, 0), coalesce((h.state #>> '{stats,quests}')::int, 0),
         coalesce((h.state #>> '{stats,deaths}')::int, 0), coalesce((h.state ->> 'gold')::int, 0),
         coalesce((h.state #>> '{stats,pvp,wins}')::int, 0), coalesce((h.state #>> '{stats,pvp,battles}')::int, 0),
         coalesce(jsonb_array_length(h.state -> 'collection'), 0), h.state ->> 'town',
         case when h.user_id = (select auth.uid()) then coalesce((select jsonb_agg(jsonb_build_object('slot', n - 1, 'name', item ->> 'name', 'power', item ->> 'power') order by n)
                   from jsonb_array_elements(coalesce(h.state -> 'equipment', '[]'::jsonb)) with ordinality as gear(item, n)
                   where item <> 'null'::jsonb), '[]'::jsonb) else '[]'::jsonb end,
         case when h.user_id = (select auth.uid()) then coalesce(h.state -> 'abilities', '{}'::jsonb) else '{}'::jsonb end,
         case when jsonb_typeof(h.state -> 'companion') = 'object'
           then jsonb_build_object('name', h.state #>> '{companion,name}', 'type', h.state #>> '{companion,type}')
           else null end,
         case when h.user_id = (select auth.uid()) then coalesce((select jsonb_agg(jsonb_build_object('t', entry -> 't', 'text', entry ->> 'text') order by n desc)
                   from (select entry, n from jsonb_array_elements(coalesce(h.state -> 'chronicle', '[]'::jsonb)) with ordinality as log(entry, n)
                         order by n desc limit 8) latest), '[]'::jsonb) else '[]'::jsonb end,
         coalesce(h.user_id = (select auth.uid()), false), h.profile_shared, h.updated_at,
         case when h.profile_hidden and h.user_id <> (select auth.uid()) then '' else h.profile_description end,
         case when h.profile_hidden and h.user_id <> (select auth.uid()) then null else h.portrait_path end
  from public.heroes h
  where (h.profile_shared or h.user_id = (select auth.uid()))
    and ((p_id is not null and h.public_id = p_id)
      or (p_id is null and char_length(p_name) between 2 and 24 and lower(h.name) = lower(p_name)))
  order by h.created_at, h.public_id limit 30;
$$;
revoke all on function public.public_hero_dossier(text, uuid) from public, anon, authenticated;
grant execute on function public.public_hero_dossier(text, uuid) to anon, authenticated;

create function public.hero_public_activity(p_id uuid)
returns table(id text, kind text, title text, body text, created_at timestamptz, link text)
language sql security definer set search_path = '' stable as $$
  select n.id::text, 'article'::text, case when n.kind = 'community' then n.title else n.subject end,
         n.body, n.created_at,
         '#/entry/' || n.kind || '/' || case when n.kind = 'community' then n.id::text else n.subject end
  from public.heroes h join public.encyclopedia_notes n on n.author_id = h.user_id
  where h.public_id = p_id and (h.profile_shared or h.user_id = (select auth.uid()))
    and n.moderation_status = 'published'
  union all
  select ('world-' || e.n)::text, 'world'::text, 'Упоминание в мире', left(e.entry ->> 'text',800),
         to_timestamp((e.entry ->> 't')::bigint / 1000.0), '#/tab/world'
  from public.heroes h cross join public.world w
    cross join lateral jsonb_array_elements(coalesce(w.state -> 'events','[]'::jsonb))
      with ordinality as e(entry,n)
  where h.public_id = p_id and (h.profile_shared or h.user_id = (select auth.uid()))
    and (e.entry ->> 't') ~ '^[0-9]{12,14}$'
    and position(lower(h.name) in lower(e.entry ->> 'text')) > 0
  union all
  select ('bill-' || (b.entry ->> 'id'))::text, 'book'::text, 'Книга Судеб',
         'Закон №' || (b.entry ->> 'id') || ' · ' || coalesce(b.entry ->> 'type','решение') ||
           ' · ' || coalesce(b.entry ->> 'state','на рассмотрении'),
         to_timestamp((b.entry ->> 'createdAt')::bigint / 1000.0), '#/tab/world'
  from public.heroes h cross join public.world w
    cross join lateral jsonb_array_elements(coalesce(w.state -> 'bills','[]'::jsonb)) as b(entry)
  where h.public_id = p_id and (h.profile_shared or h.user_id = (select auth.uid()))
    and b.entry ->> 'authorName' = h.name and (b.entry ->> 'createdAt') ~ '^[0-9]{12,14}$'
  order by created_at desc limit 40;
$$;
revoke all on function public.hero_public_activity(uuid) from public, anon, authenticated;
grant execute on function public.hero_public_activity(uuid) to anon, authenticated;

drop policy encyclopedia_notes_read on public.encyclopedia_notes;
create policy encyclopedia_notes_read on public.encyclopedia_notes for select to anon, authenticated
using (moderation_status = 'published' or author_id = (select auth.uid())
  or (select public.site_role()) in ('admin','moderator'));
revoke select on public.encyclopedia_notes from anon, authenticated;
grant select (id, kind, subject, title, body, created_at, moderation_status) on public.encyclopedia_notes to anon, authenticated;

create table public.content_reports (
  id uuid primary key default gen_random_uuid(), reporter_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  target_kind text not null check (target_kind in ('hero','note')),
  target_id uuid not null, reason text not null check (char_length(btrim(reason)) between 10 and 500),
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now()
);
create index content_reports_status_idx on public.content_reports(status, created_at);
alter table public.content_reports enable row level security;
grant select(id,target_kind,target_id,reason,status,created_at) on public.content_reports to authenticated;
create policy reports_moderate on public.content_reports for select to authenticated
using ((select public.site_role()) in ('admin','moderator'));

create function public.report_content(p_kind text, p_id uuid, p_reason text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'reason: 10–500 characters'; end if;
  if (select count(*) from public.content_reports where reporter_id = (select auth.uid())
      and created_at > now() - interval '1 day') >= 10 then raise exception 'daily report limit'; end if;
  if p_kind = 'hero' then
    if not exists(select 1 from public.heroes where public_id = p_id and profile_shared)
      then raise exception 'profile not found'; end if;
  elsif p_kind = 'note' then
    if not exists(select 1 from public.encyclopedia_notes where id = p_id and moderation_status = 'published')
      then raise exception 'note not found'; end if;
  else raise exception 'invalid target'; end if;
  insert into public.content_reports(reporter_id,target_kind,target_id,reason)
    values ((select auth.uid()),p_kind,p_id,btrim(p_reason));
  return true;
end;
$$;
revoke all on function public.report_content(text, uuid, text) from public, anon, authenticated;
grant execute on function public.report_content(text, uuid, text) to authenticated;

create function public.moderate_content(p_kind text, p_id uuid, p_action text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select public.site_role()) not in ('admin','moderator') then raise exception 'not permitted' using errcode = '42501'; end if;
  if p_kind = 'note' and p_action in ('publish','reject') then
    update public.encyclopedia_notes set moderation_status = case when p_action = 'publish' then 'published' else 'rejected' end where id = p_id;
  elsif p_kind = 'hero' and p_action in ('hide','restore') then
    update public.heroes set profile_hidden = (p_action = 'hide') where public_id = p_id;
  elsif p_kind = 'report' and p_action = 'close' then
    update public.content_reports set status = 'closed' where id = p_id;
  else raise exception 'invalid moderation action'; end if;
  return found;
end;
$$;
revoke all on function public.moderate_content(text, uuid, text) from public, anon, authenticated;
grant execute on function public.moderate_content(text, uuid, text) to authenticated;

-- Immutable event stream; each edition is computed from captured events in the UTC day.
create table public.newspaper_events (
  id bigserial primary key, occurred_at timestamptz not null,
  source text not null check (source in ('world','hero')),
  hero_id uuid references public.heroes(public_id) on delete cascade,
  hero_name text, body text not null check (char_length(body) <= 800),
  score int not null,
  unique(source, occurred_at, body)
);
create index newspaper_events_date_idx on public.newspaper_events(occurred_at desc, score desc);
alter table public.newspaper_events enable row level security;
revoke all on public.newspaper_events from public, anon, authenticated;

create function private.capture_newspaper_events() returns trigger language plpgsql
security definer set search_path = '' as $$
declare entry jsonb; stamp bigint; line text; rank int;
begin
  if tg_table_name = 'heroes' then
    if not new.profile_shared then return new; end if;
    if tg_op = 'INSERT' then
      -- Newly created heroes have no significant history yet.
      return new;
    end if;
  end if;
  for entry in select value from jsonb_array_elements(coalesce(new.state ->
      case when tg_table_name = 'heroes' then 'chronicle' else 'events' end, '[]'::jsonb))
      where not coalesce(old.state ->
      case when tg_table_name = 'heroes' then 'chronicle' else 'events' end, '[]'::jsonb) @> jsonb_build_array(value)
  loop
    line := left(coalesce(entry ->> 'text',''), 800);
    if length(line) < 12 then continue; end if;
    stamp := case when (entry ->> 't') ~ '^[0-9]{12,14}$' then (entry ->> 't')::bigint else null end;
    if stamp is null or stamp > (extract(epoch from now()) * 1000)::bigint + 60000 then continue; end if;
    if tg_table_name = 'world' then
      rank := case when line ~* 'открыли|открыт|легенда о земле|Переворот|разрастается|Границы известного мира' then 90 else 45 end;
      if rank = 45 then continue; end if;
    else
      rank := case when line ~* 'уровень|легендар|арен|победил|победила|основал|создал гильдию|открыл' then 70 else 0 end;
      if rank = 0 then continue; end if;
    end if;
    insert into public.newspaper_events(occurred_at,source,hero_id,hero_name,body,score)
    values (to_timestamp(stamp / 1000.0), case when tg_table_name = 'heroes' then 'hero' else 'world' end,
      case when tg_table_name = 'heroes' then new.public_id else null end,
      case when tg_table_name = 'heroes' then new.name else null end, line, rank)
    on conflict(source,occurred_at,body) do nothing;
  end loop;
  return new;
end;
$$;
create trigger newspaper_world after update of state on public.world
for each row execute function private.capture_newspaper_events();
create trigger newspaper_hero after insert or update of state, profile_shared on public.heroes
for each row execute function private.capture_newspaper_events();

create function public.newspaper_issue(p_day date)
returns table(id bigint, occurred_at timestamptz, source text, hero_id uuid, hero_name text, body text, score int)
language sql security definer set search_path = '' stable as $$
  select e.id, e.occurred_at, e.source, e.hero_id, e.hero_name, e.body, e.score
  from public.newspaper_events e
  where p_day between current_date - 365 and current_date
    and e.occurred_at >= p_day::timestamptz and e.occurred_at < (p_day + 1)::timestamptz
    and (e.hero_id is null or exists(select 1 from public.heroes h where h.public_id = e.hero_id and h.profile_shared))
  order by e.score desc, e.occurred_at desc, e.id desc limit 12;
$$;
revoke all on function public.newspaper_issue(date) from public, anon, authenticated;
grant execute on function public.newspaper_issue(date) to anon, authenticated;

create function public.newspaper_days() returns table(day date, events bigint)
language sql security definer set search_path = '' stable as $$
  select (e.occurred_at at time zone 'UTC')::date, count(*)
  from public.newspaper_events e
  where e.occurred_at >= now() - interval '365 days'
    and (e.hero_id is null or exists(select 1 from public.heroes h where h.public_id = e.hero_id and h.profile_shared))
  group by 1 order by 1 desc limit 60;
$$;
revoke all on function public.newspaper_days() from public, anon, authenticated;
grant execute on function public.newspaper_days() to anon, authenticated;

create function public.newspaper_hero_mentions(p_id uuid) returns table(day date, body text)
language sql security definer set search_path = '' stable as $$
  select issue.day, issue.body from (
    select (e.occurred_at at time zone 'UTC')::date as day, e.body, e.hero_id,
      row_number() over (partition by (e.occurred_at at time zone 'UTC')::date
                         order by e.score desc, e.occurred_at desc, e.id desc) as position
    from public.newspaper_events e
    where e.occurred_at >= now() - interval '365 days'
      and (e.hero_id is null or exists(select 1 from public.heroes h where h.public_id = e.hero_id and h.profile_shared))
  ) issue where issue.position <= 12 and issue.hero_id = p_id
  order by issue.day desc limit 20;
$$;
revoke all on function public.newspaper_hero_mentions(uuid) from public, anon, authenticated;
grant execute on function public.newspaper_hero_mentions(uuid) to anon, authenticated;

-- Seed publicly visible recent events only; never inspect or publish private hero chronicles.
insert into public.newspaper_events(occurred_at,source,hero_id,hero_name,body,score)
select to_timestamp((e.value ->> 't')::bigint / 1000.0), 'world', null, null,
       left(e.value ->> 'text',800), 90
from public.world w cross join lateral jsonb_array_elements(coalesce(w.state -> 'events','[]'::jsonb)) e
where (e.value ->> 't') ~ '^[0-9]{12,14}$'
  and e.value ->> 'text' ~* 'открыли|открыт|легенда о земле|Переворот|разрастается|Границы известного мира'
on conflict(source,occurred_at,body) do nothing;
