-- Audit item 3: the hero's journal (last 80 entries) and diary/chronicle (last 500 important ones)
-- move out of heroes.state into their own table, so a game tick no longer rewrites ~600 diary
-- entries inside the hero's JSON. Each tick now inserts only the new lines.
--
-- CHANGES EXISTING DATA: copies every hero's `diary` and `chronicle` arrays into public.hero_diary,
-- then removes the two keys from heroes.state. Both steps run in this one migration (one transaction),
-- so either everything moves or nothing does.
--
-- Order of deployment: apply this migration, then deploy the code from the same PR. The code also
-- works before the migration (it falls back to game_load/game_save while game_load2 does not exist)
-- and heals any hero that an older deployment saved with the arrays still inside the state.

create table public.hero_diary (
  seq bigserial primary key,
  user_id uuid not null references public.heroes(user_id) on delete cascade,
  list smallint not null check (list in (0, 1)), -- 0 = journal (every recent entry), 1 = chronicle (important events)
  t bigint not null,
  kind text not null check (char_length(kind) <= 40),
  body text not null check (char_length(body) <= 4000),
  from_t bigint
);
create index hero_diary_user_list_idx on public.hero_diary(user_id, list, seq desc);
alter table public.hero_diary enable row level security;
revoke all on public.hero_diary from public, anon, authenticated;
revoke all on sequence public.hero_diary_seq_seq from public, anon, authenticated;

-- 1. copy (no trigger exists yet, so old entries do not reach the newspaper again)
insert into public.hero_diary(user_id, list, t, kind, body, from_t)
select h.user_id, src.list, (e.entry ->> 't')::bigint, coalesce(e.entry ->> 'kind', 'misc'),
       left(coalesce(e.entry ->> 'text', ''), 4000),
       case when (e.entry ->> 'from') ~ '^[0-9]+$' then (e.entry ->> 'from')::bigint end
from public.heroes h
cross join lateral (values (0::smallint, 'diary'), (1::smallint, 'chronicle')) as src(list, key)
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(h.state -> src.key) = 'array' then h.state -> src.key else '[]'::jsonb end
) with ordinality as e(entry, n)
where (e.entry ->> 't') ~ '^[0-9]+$'
order by h.user_id, src.list, e.n;

-- 2. remove the arrays from the hero JSON; the version bump makes any in-flight save of the old shape retry
update public.heroes
   set state = state - 'diary' - 'chronicle', version = version + 1
 where state ? 'diary' or state ? 'chronicle';

-- entries as the game engine expects them: { t, kind, text, from? }, oldest first
create or replace function private.hero_diary_list(p_user uuid, p_list smallint, p_limit int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('t', d.t, 'kind', d.kind, 'text', d.body, 'from', d.from_t)) order by d.seq), '[]'::jsonb)
  from (select * from public.hero_diary
         where user_id = p_user and list = p_list order by seq desc limit p_limit) d;
$$;
revoke all on function private.hero_diary_list(uuid, smallint, int) from public, anon, authenticated;

create or replace function public.game_load2(p_user uuid, p_secret text)
returns table(state jsonb, version int, last_tick timestamptz, journal jsonb, chronicle jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_secret(p_secret);
  return query select h.state, h.version, h.last_tick,
                      private.hero_diary_list(h.user_id, 0::smallint, 80),
                      private.hero_diary_list(h.user_id, 1::smallint, 500)
                 from public.heroes h where h.user_id = p_user;
end $$;

-- Saves the hero (optimistic lock on version) and appends the new diary lines in the same transaction.
-- p_replace: the hero still carried the arrays in its state (saved by an older deployment) — rewrite its lists.
create or replace function public.game_save2(p_user uuid, p_state jsonb, p_level int, p_last_tick timestamptz,
  p_version int, p_journal jsonb, p_chronicle jsonb, p_replace boolean, p_secret text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare cut bigint;
begin
  perform private.check_secret(p_secret);
  update public.heroes
     set state = p_state - 'diary' - 'chronicle', level = p_level, last_tick = p_last_tick,
         version = version + 1, updated_at = now()
   where user_id = p_user and version = p_version;
  if not found then return false; end if;
  if p_replace then delete from public.hero_diary where user_id = p_user; end if;
  insert into public.hero_diary(user_id, list, t, kind, body, from_t)
  select p_user, src.list, (e.entry ->> 't')::bigint, coalesce(e.entry ->> 'kind', 'misc'),
         left(coalesce(e.entry ->> 'text', ''), 4000),
         case when (e.entry ->> 'from') ~ '^[0-9]+$' then (e.entry ->> 'from')::bigint end
  from (values (0::smallint, coalesce(p_journal, '[]'::jsonb)), (1::smallint, coalesce(p_chronicle, '[]'::jsonb))) as src(list, items)
  cross join lateral jsonb_array_elements(case when jsonb_typeof(src.items) = 'array' then src.items else '[]'::jsonb end)
       with ordinality as e(entry, n)
  where (e.entry ->> 't') ~ '^[0-9]+$'
  order by src.list, e.n;
  -- keep the same limits as the engine (DIARY_LIMIT / CHRONICLE_LIMIT)
  select seq into cut from public.hero_diary where user_id = p_user and list = 0 order by seq desc offset 80 limit 1;
  if cut is not null then delete from public.hero_diary where user_id = p_user and list = 0 and seq <= cut; end if;
  select seq into cut from public.hero_diary where user_id = p_user and list = 1 order by seq desc offset 500 limit 1;
  if cut is not null then delete from public.hero_diary where user_id = p_user and list = 1 and seq <= cut; end if;
  return true;
end $$;

revoke all on function public.game_load2(uuid, text),
  public.game_save2(uuid, jsonb, int, timestamptz, int, jsonb, jsonb, boolean, text) from public, anon, authenticated;
grant execute on function public.game_load2(uuid, text),
  public.game_save2(uuid, jsonb, int, timestamptz, int, jsonb, jsonb, boolean, text) to service_role;

-- Newspaper: hero milestones now come from new chronicle rows (same public summaries as before,
-- never the diary line itself). The old trigger on heroes.state finds no chronicle and stays silent.
create or replace function private.capture_newspaper_diary() returns trigger language plpgsql
security definer set search_path = '' as $$
declare h record; summary text; line text;
begin
  if new.list <> 1 then return new; end if;
  select public_id, name, profile_shared into h from public.heroes where user_id = new.user_id;
  if not found or not h.profile_shared then return new; end if;
  line := left(new.body, 800);
  if length(line) < 12 then return new; end if;
  if new.t > (extract(epoch from now()) * 1000)::bigint + 60000 then return new; end if;
  if line ~* 'уровень:[[:space:]]*[0-9]+[[:space:]]*→[[:space:]]*[0-9]+'
    then summary := 'Новый уровень: ' || substring(line from 'уровень:[[:space:]]*[0-9]+[[:space:]]*→[[:space:]]*([0-9]+)') || '.';
  elsif line ~* 'побед.*арен|арен.*побед' then summary := 'Победа на арене.';
  elsif line ~* 'основал.*гильдию|основала.*гильдию|создал.*гильдию|создала.*гильдию'
    then summary := 'Основана новая гильдия.';
  else return new; end if;
  insert into public.newspaper_events(occurred_at, source, hero_id, hero_name, body, score)
  values (to_timestamp(new.t / 1000.0), 'hero', h.public_id, h.name, summary, 70)
  on conflict(source, occurred_at, body) do nothing;
  return new;
end $$;
revoke all on function private.capture_newspaper_diary() from public, anon, authenticated;
create trigger newspaper_hero_diary after insert on public.hero_diary
for each row execute function private.capture_newspaper_diary();

-- Dossier: the owner's last 8 chronicle lines now come from the table.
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
         case when h.user_id = (select auth.uid()) then coalesce((select jsonb_agg(jsonb_build_object('t', d.t, 'text', d.body) order by d.seq desc)
                   from (select seq, t, body from public.hero_diary
                          where user_id = h.user_id and list = 1 order by seq desc limit 8) d), '[]'::jsonb) else '[]'::jsonb end,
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
