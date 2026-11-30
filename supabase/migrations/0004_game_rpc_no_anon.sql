-- Apply after the /api/game version that sends the player's JWT is deployed.
-- The API calls game RPCs as the player (role authenticated), so anonymous
-- callers lose access entirely. The secret check stays as a second lock.
revoke all on function public.game_load(uuid, text), public.game_create(uuid, text, jsonb, text),
  public.game_save(uuid, jsonb, int, timestamptz, int, text)
  from public, anon;
grant execute on function public.game_load(uuid, text), public.game_create(uuid, text, jsonb, text),
  public.game_save(uuid, jsonb, int, timestamptz, int, text)
  to authenticated, service_role;
