-- UI: leaderboard by several stats and self-service account deletion.

-- Rating like The Tale's ratings page: sort by level, wins, quests or collection pages.
create or replace function public.leaderboard_stats(p_sort text default 'level', p_limit int default 50)
returns table(name text, level int, kills int, quests int, collection int, deaths int)
language sql security definer set search_path = '' stable as $$
  with r as (
    select h.name, h.level, h.created_at,
           coalesce((h.state #>> '{stats,kills}')::int, 0) as kills,
           coalesce((h.state #>> '{stats,quests}')::int, 0) as quests,
           case when jsonb_typeof(h.state -> 'collection') = 'array' then jsonb_array_length(h.state -> 'collection') else 0 end as collection,
           coalesce((h.state #>> '{stats,deaths}')::int, 0) as deaths
      from public.heroes h
  )
  select r.name, r.level, r.kills, r.quests, r.collection, r.deaths from r
   order by case p_sort when 'kills' then r.kills when 'quests' then r.quests when 'collection' then r.collection else r.level end desc,
            r.level desc, r.created_at asc
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;
revoke all on function public.leaderboard_stats(text, int) from public;
grant execute on function public.leaderboard_stats(text, int) to anon, authenticated;

-- A signed-in user deletes their own account; the hero row goes with it (on delete cascade).
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  delete from auth.users where id = uid;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
