-- Storage policies cannot rely on heroes' own RLS when an anonymous visitor opens a shared portrait.
create function public.can_read_hero_portrait(p_path text) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists(select 1 from public.heroes h
    where h.public_id::text = split_part(p_path, '/', 1)
      and (h.user_id = (select auth.uid()) or (h.profile_shared and not h.profile_hidden)));
$$;
create function public.can_write_hero_portrait(p_path text) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists(select 1 from public.heroes h
    where h.public_id::text = split_part(p_path, '/', 1) and h.user_id = (select auth.uid()));
$$;
create function public.can_delete_hero_portrait(p_path text) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists(select 1 from public.heroes h
    where h.public_id::text = split_part(p_path, '/', 1)
      and (h.user_id = (select auth.uid()) or (select public.site_role()) in ('admin','moderator')));
$$;
revoke all on function public.can_read_hero_portrait(text), public.can_write_hero_portrait(text), public.can_delete_hero_portrait(text)
  from public, anon, authenticated;
grant execute on function public.can_read_hero_portrait(text) to anon, authenticated;
grant execute on function public.can_write_hero_portrait(text), public.can_delete_hero_portrait(text) to authenticated;

drop policy hero_portraits_read on storage.objects;
drop policy hero_portraits_insert on storage.objects;
drop policy hero_portraits_update on storage.objects;
drop policy hero_portraits_delete on storage.objects;
create policy hero_portraits_read on storage.objects for select to anon, authenticated
using (bucket_id = 'hero-portraits' and (select public.can_read_hero_portrait(storage.objects.name)));
create policy hero_portraits_insert on storage.objects for insert to authenticated
with check (bucket_id = 'hero-portraits' and storage.objects.name ~ '^[0-9a-f-]{36}/portrait[.](jpg|png|webp)$'
  and (select public.can_write_hero_portrait(storage.objects.name)));
create policy hero_portraits_update on storage.objects for update to authenticated
using (bucket_id = 'hero-portraits' and (select public.can_write_hero_portrait(storage.objects.name)))
with check (bucket_id = 'hero-portraits' and (select public.can_write_hero_portrait(storage.objects.name)));
create policy hero_portraits_delete on storage.objects for delete to authenticated
using (bucket_id = 'hero-portraits' and (select public.can_delete_hero_portrait(storage.objects.name)));
