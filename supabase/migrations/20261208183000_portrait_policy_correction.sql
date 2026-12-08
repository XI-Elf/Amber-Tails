-- Qualify the outer storage object name; heroes has a name column too.
drop policy hero_portraits_read on storage.objects;
drop policy hero_portraits_insert on storage.objects;
drop policy hero_portraits_update on storage.objects;
drop policy hero_portraits_delete on storage.objects;
create policy hero_portraits_read on storage.objects for select to anon, authenticated
using (bucket_id = 'hero-portraits' and exists (
  select 1 from public.heroes h where h.public_id::text = split_part(storage.objects.name, '/', 1)
  and (h.user_id = (select auth.uid()) or (h.profile_shared and not h.profile_hidden))));
create policy hero_portraits_insert on storage.objects for insert to authenticated
with check (bucket_id = 'hero-portraits' and storage.objects.name ~ '^[0-9a-f-]{36}/portrait[.](jpg|png|webp)$'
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
