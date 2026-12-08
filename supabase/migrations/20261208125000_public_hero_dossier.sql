-- Public profiles expose only selected game fields, and only when the owner shares the page.
-- The account id, private preferences and full game state remain inaccessible.
create function public.public_hero_dossier(p_name text default null, p_id uuid default null)
returns table(id uuid, name text, level int, race text, gender text, archetype text, hero_class text,
              hp int, max_hp int, kills int, quests int, deaths int, gold int,
              arena_wins int, arena_battles int, collection_count int, town text,
              equipment jsonb, abilities jsonb, companion jsonb, chronicle jsonb,
              is_mine boolean, shared boolean, updated_at timestamptz)
language sql security definer set search_path = '' stable as $$
  select h.public_id, h.name, h.level, h.state ->> 'race', h.state ->> 'gender',
         h.state ->> 'archetype', h.state ->> 'heroClass',
         floor((h.state ->> 'hp')::numeric)::int, floor((h.state ->> 'maxHp')::numeric)::int,
         coalesce((h.state #>> '{stats,kills}')::int, 0), coalesce((h.state #>> '{stats,quests}')::int, 0),
         coalesce((h.state #>> '{stats,deaths}')::int, 0), coalesce((h.state ->> 'gold')::int, 0),
         coalesce((h.state #>> '{stats,pvp,wins}')::int, 0), coalesce((h.state #>> '{stats,pvp,battles}')::int, 0),
         coalesce(jsonb_array_length(h.state -> 'collection'), 0), h.state ->> 'town',
         coalesce((select jsonb_agg(jsonb_build_object('slot', n - 1, 'name', item ->> 'name', 'power', item ->> 'power') order by n)
                   from jsonb_array_elements(coalesce(h.state -> 'equipment', '[]'::jsonb)) with ordinality as gear(item, n)
                   where item <> 'null'::jsonb), '[]'::jsonb),
         coalesce(h.state -> 'abilities', '{}'::jsonb),
         case when jsonb_typeof(h.state -> 'companion') = 'object'
           then jsonb_build_object('name', h.state #>> '{companion,name}', 'type', h.state #>> '{companion,type}')
           else null end,
         coalesce((select jsonb_agg(jsonb_build_object('t', entry -> 't', 'text', entry ->> 'text') order by n desc)
                   from (select entry, n from jsonb_array_elements(coalesce(h.state -> 'chronicle', '[]'::jsonb))
                         with ordinality as events(entry, n) order by n desc limit 8) recent), '[]'::jsonb),
         coalesce(h.user_id = (select auth.uid()), false), h.profile_shared, h.updated_at
  from public.heroes h
  where (h.profile_shared or h.user_id = (select auth.uid()))
    and ((p_id is not null and h.public_id = p_id)
      or (p_id is null and char_length(p_name) between 2 and 24 and lower(h.name) = lower(p_name)))
  order by h.created_at, h.public_id
  limit 30;
$$;
revoke all on function public.public_hero_dossier(text, uuid) from public, anon, authenticated;
grant execute on function public.public_hero_dossier(text, uuid) to anon, authenticated;
