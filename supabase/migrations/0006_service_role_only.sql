-- Apply only after a deployment with SUPABASE_SERVICE_ROLE_KEY is live:
-- the API then calls game and world RPCs as service_role, and players or
-- anonymous visitors can no longer call them directly. The secret stays as a second lock.
revoke execute on function public.game_load(uuid, text), public.game_create(uuid, text, jsonb, text),
  public.game_save(uuid, jsonb, int, timestamptz, int, text), public.game_rate(uuid, text)
  from public, anon, authenticated;
revoke execute on function public.world_load(), public.world_save(jsonb, int, text)
  from public, anon, authenticated;
grant execute on function public.game_load(uuid, text), public.game_create(uuid, text, jsonb, text),
  public.game_save(uuid, jsonb, int, timestamptz, int, text), public.game_rate(uuid, text),
  public.world_load(), public.world_save(jsonb, int, text)
  to service_role;
