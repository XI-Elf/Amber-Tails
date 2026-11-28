-- Apply ONLY after SUPABASE_SERVICE_ROLE_KEY is set in Vercel and deployed:
-- then /api/game calls the RPCs as service_role and players can't reach them at all.
revoke execute on function public.game_load(uuid, text), public.game_create(uuid, text, jsonb, text),
  public.game_save(uuid, jsonb, int, timestamptz, int, text), public.game_rate(uuid, text)
  from authenticated;
