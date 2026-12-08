-- Curated illustrations can be committed with the site as well as uploaded by an editor.
alter table public.newspaper_editions drop constraint if exists newspaper_editions_image_path_check;
alter table public.newspaper_editions add constraint newspaper_editions_image_path_check
  check (image_path is null or image_path ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f-]{36}[.](jpg|png|webp)$'
    or image_path ~ '^/art/newspaper/[0-9]{4}-[0-9]{2}-[0-9]{2}[.]png$');

create or replace function public.save_newspaper_edition(p_day date, p_headline text, p_lead text, p_image_path text,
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
  if p_image_path is not null and not (
      p_image_path = '/art/newspaper/' || p_day::text || '.png'
      or (p_image_path ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f-]{36}[.](jpg|png|webp)$'
        and split_part(p_image_path,'/',1) = p_day::text
        and exists(select 1 from storage.objects where bucket_id = 'newspaper-art' and name = p_image_path)))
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
