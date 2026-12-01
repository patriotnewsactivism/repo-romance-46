-- Post-scan AI pipeline (Prompt Weaver → CodeForge-v2 → AI-Assist).
--
-- Runs automatically after every completed portfolio scan and stores its
-- per-stage state (status, model, output, error) as one JSON document so the
-- analysis detail page can poll a single column.
alter table public.analyses add column if not exists post_scan_pipeline jsonb;

alter table public.analyses add column if not exists post_scan_pipeline_status text;

alter table public.analyses add column if not exists post_scan_pipeline_updated_at timestamptz;
