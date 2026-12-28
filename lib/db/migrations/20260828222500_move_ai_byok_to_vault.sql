-- Ported from supabase/migrations/20260828222500_move_ai_byok_to_vault.sql
-- Supabase platform statements (RLS policies, auth.users FKs, Vault RPCs) removed.
--
-- The original migration copied plaintext BYOK values into Supabase Vault via
-- public.repo_finisher_store_ai_secret(). That function does not exist on
-- self-hosted Postgres. Leave historical keys in custom_ai_key; the API still
-- reads that column, and 9999_ai_credentials_encrypted.sql adds the sealed
-- encrypted_secret column used by current writes.

alter table public.user_preferences
  add column if not exists custom_ai_vault_secret_id uuid;
