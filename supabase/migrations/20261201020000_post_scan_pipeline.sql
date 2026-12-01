-- Ported from lib/db/migrations/20261201020000_post_scan_pipeline.sql
-- Supabase platform statements (RLS policies, auth.users FKs, Vault RPCs) removed.

-- Post-scan AI pipeline (Prompt Weaver → CodeForge-v2 → AI-Assist).
alter table public.analyses add column if not exists post_scan_pipeline jsonb;

alter table public.analyses add column if not exists post_scan_pipeline_status text;

alter table public.analyses add column if not exists post_scan_pipeline_updated_at timestamptz;
