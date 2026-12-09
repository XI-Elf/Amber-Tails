-- Security status for the admin page «Безопасность» (api/security.ts).
-- Read-only: reports facts about roles, grants, RLS and storage; changes nothing.
-- Callable only by the server (service_role) with the game secret.
create or replace function public.security_status(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_secret(p_secret);
  return jsonb_build_object(
    'admins', (select count(*) from public.site_roles where role = 'admin'),
    'moderators', (select count(*) from public.site_roles where role = 'moderator'),
    'game_secret_set', exists(select 1 from private.config where key = 'game_secret' and length(value) >= 32),
    -- every public table must have row level security switched on
    'tables_without_rls', coalesce((select jsonb_agg(c.relname order by c.relname)
      from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity), '[]'::jsonb),
    -- functions anyone without an account can call (expected: the public read-only ones)
    'anon_functions', coalesce((select jsonb_agg(distinct p.proname order by p.proname)
      from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')), '[]'::jsonb),
    -- secret-gated server RPCs (they take p_secret) must not be callable by players or visitors
    'open_server_rpcs', coalesce((select jsonb_agg(distinct p.proname order by p.proname)
      from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and 'p_secret' = any(coalesce(p.proargnames, '{}'))
        and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), '[]'::jsonb),
    -- security definer functions without a fixed search_path can be hijacked through the path
    'definer_without_search_path', coalesce((select jsonb_agg(n.nspname || '.' || p.proname order by n.nspname, p.proname)
      from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where p.prosecdef and n.nspname in ('public', 'private')
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')), '[]'::jsonb),
    'public_buckets', coalesce((select jsonb_agg(b.id order by b.id) from storage.buckets b where b.public), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.security_status(text) from public, anon, authenticated;
grant execute on function public.security_status(text) to service_role;
