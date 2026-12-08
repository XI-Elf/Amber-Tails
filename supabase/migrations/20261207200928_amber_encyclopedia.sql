-- The public identifier is independent of the account UUID.
alter table public.heroes add column public_id uuid not null default gen_random_uuid() unique;
alter table public.heroes add column profile_shared boolean not null default false;
create index heroes_public_name_idx on public.heroes (lower(name), created_at);

create function public.public_hero_profiles(p_name text default null, p_id uuid default null)
returns table(id uuid, name text, level int, race text, gender text, archetype text, hero_class text,
              hp int, max_hp int, kills int, quests int, is_mine boolean, shared boolean)
language sql security definer set search_path = '' stable as $$
  select h.public_id, h.name, h.level, h.state ->> 'race', h.state ->> 'gender',
         h.state ->> 'archetype', h.state ->> 'heroClass',
         floor((h.state ->> 'hp')::numeric)::int, floor((h.state ->> 'maxHp')::numeric)::int,
         (h.state #>> '{stats,kills}')::int, (h.state #>> '{stats,quests}')::int,
         coalesce(h.user_id = (select auth.uid()), false), h.profile_shared
  from public.heroes h
  where (h.profile_shared or h.user_id = (select auth.uid()))
    and ((p_id is not null and h.public_id = p_id)
      or (p_id is null and char_length(p_name) between 2 and 24 and lower(h.name) = lower(p_name)))
  order by h.created_at, h.public_id
  limit 30;
$$;
revoke all on function public.public_hero_profiles(text, uuid) from public, anon, authenticated;
grant execute on function public.public_hero_profiles(text, uuid) to anon, authenticated;

create function public.set_hero_profile_shared(p_shared boolean)
returns boolean
language sql security definer set search_path = '' volatile as $$
  update public.heroes set profile_shared = p_shared
  where user_id = (select auth.uid()) and p_shared is not null
  returning profile_shared;
$$;
revoke all on function public.set_hero_profile_shared(boolean) from public, anon, authenticated;
grant execute on function public.set_hero_profile_shared(boolean) to authenticated;

create table public.encyclopedia_notes (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('mobs', 'artifacts', 'races', 'titles', 'companions', 'abilities', 'cards', 'collection', 'community')),
  subject text not null check (char_length(subject) <= 200),
  title text not null default '' check (title = btrim(title) and char_length(title) <= 100),
  body text not null check (body ~ '[^[:space:]]' and char_length(body) <= 2000),
  created_at timestamptz not null default now(),
  check ((kind = 'community' and subject = '' and title ~ '[^[:space:]]')
      or (kind <> 'community' and subject ~ '[^[:space:]]' and title = ''))
);
create index encyclopedia_notes_subject_idx on public.encyclopedia_notes (kind, subject, created_at desc, id desc);
create index encyclopedia_notes_author_idx on public.encyclopedia_notes (author_id);
alter table public.encyclopedia_notes enable row level security;

revoke all on public.encyclopedia_notes from public, anon, authenticated;
grant select (id, kind, subject, title, body, created_at) on public.encyclopedia_notes to anon, authenticated;
grant insert (kind, subject, title, body) on public.encyclopedia_notes to authenticated;
create policy encyclopedia_notes_read on public.encyclopedia_notes for select to anon, authenticated using (true);
create policy encyclopedia_notes_publish on public.encyclopedia_notes for insert to authenticated
  with check ((select auth.uid()) = author_id and
    not coalesce((select auth.jwt()) ->> 'is_anonymous' = 'true', false));
