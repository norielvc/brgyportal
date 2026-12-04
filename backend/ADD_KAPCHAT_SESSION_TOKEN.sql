-- Add per-session secret token to kapchat_messages so public portal callers only see their own tab session
ALTER TABLE public.kapchat_messages
  ADD COLUMN IF NOT EXISTS session_token TEXT;

CREATE INDEX IF NOT EXISTS idx_kapchat_messages_session_token
  ON public.kapchat_messages (tenant_id, session_token)
  WHERE session_token IS NOT NULL;
