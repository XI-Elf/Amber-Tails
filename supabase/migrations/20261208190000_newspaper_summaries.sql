-- Public newspaper blurbs must not reproduce private chronicle entries verbatim.
create or replace function private.capture_newspaper_events() returns trigger language plpgsql
security definer set search_path = '' as $$
declare entry jsonb; stamp bigint; line text; rank int; summary text; event_key text;
begin
  event_key := case when tg_table_name = 'heroes' then 'chronicle' else 'events' end;
  if tg_table_name = 'heroes' then
    if not new.profile_shared or tg_op = 'INSERT' then return new; end if;
  end if;
  if (new.state -> event_key) = (old.state -> event_key) then return new; end if;
  for entry in select value from jsonb_array_elements(coalesce(new.state -> event_key, '[]'::jsonb))
      where not coalesce(old.state -> event_key, '[]'::jsonb) @> jsonb_build_array(value)
  loop
    line := left(coalesce(entry ->> 'text',''), 800);
    if length(line) < 12 then continue; end if;
    stamp := case when (entry ->> 't') ~ '^[0-9]{12,14}$' then (entry ->> 't')::bigint else null end;
    if stamp is null or stamp > (extract(epoch from now()) * 1000)::bigint + 60000 then continue; end if;
    if tg_table_name = 'world' then
      if line !~* 'открыли|открыт|легенда о земле|Переворот|разрастается|Границы известного мира'
        then continue; end if;
      rank := 90; summary := line;
    else
      -- These are distinct public milestones. Never print the source diary line.
      if line ~* 'уровень:[[:space:]]*[0-9]+[[:space:]]*→[[:space:]]*[0-9]+'
        then summary := 'Новый уровень: ' || substring(line from 'уровень:[[:space:]]*[0-9]+[[:space:]]*→[[:space:]]*([0-9]+)') || '.';
      elsif line ~* 'побед.*арен|арен.*побед'
        then summary := 'Победа на арене.';
      elsif line ~* 'основал.*гильдию|основала.*гильдию|создал.*гильдию|создала.*гильдию'
        then summary := 'Основана новая гильдия.';
      else continue; end if;
      rank := 70;
    end if;
    insert into public.newspaper_events(occurred_at,source,hero_id,hero_name,body,score)
    values (to_timestamp(stamp / 1000.0), case when tg_table_name = 'heroes' then 'hero' else 'world' end,
      case when tg_table_name = 'heroes' then new.public_id else null end,
      case when tg_table_name = 'heroes' then new.name else null end, summary, rank)
    on conflict(source,occurred_at,body) do nothing;
  end loop;
  return new;
end;
$$;

update public.newspaper_events set body = case
  when body ~* 'уровень:[[:space:]]*[0-9]+[[:space:]]*→[[:space:]]*[0-9]+'
    then 'Новый уровень: ' || substring(body from 'уровень:[[:space:]]*[0-9]+[[:space:]]*→[[:space:]]*([0-9]+)') || '.'
  when body ~* 'побед.*арен|арен.*побед' then 'Победа на арене.'
  when body ~* 'основал.*гильдию|основала.*гильдию|создал.*гильдию|создала.*гильдию' then 'Основана новая гильдия.'
  else 'Значимое событие героя.' end
where source = 'hero';
