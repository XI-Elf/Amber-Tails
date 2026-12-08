-- Editorial analysis is private. Only confirmed site moderators can read or update it.
create table private.newspaper_style (
  id smallint primary key default 1 check (id = 1),
  summary text not null default '' check (char_length(summary) <= 8000),
  editor_id uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
revoke all on private.newspaper_style from public, anon, authenticated;
insert into private.newspaper_style(id,summary) values (1,'');

create function public.get_newspaper_style() returns text
language plpgsql security definer set search_path = '' stable as $$
begin
  if (select public.site_role()) not in ('admin','moderator')
    then raise exception 'not permitted' using errcode = '42501'; end if;
  return (select summary from private.newspaper_style where id = 1);
end;
$$;
revoke all on function public.get_newspaper_style() from public, anon, authenticated;
grant execute on function public.get_newspaper_style() to authenticated;

create function public.save_newspaper_style(p_summary text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select public.site_role()) not in ('admin','moderator')
    then raise exception 'not permitted' using errcode = '42501'; end if;
  if p_summary is null or char_length(p_summary) > 8000
    then raise exception 'summary too long'; end if;
  update private.newspaper_style set summary = btrim(p_summary), editor_id = (select auth.uid()), updated_at = now()
  where id = 1;
  return true;
end;
$$;
revoke all on function public.save_newspaper_style(text) from public, anon, authenticated;
grant execute on function public.save_newspaper_style(text) to authenticated;
