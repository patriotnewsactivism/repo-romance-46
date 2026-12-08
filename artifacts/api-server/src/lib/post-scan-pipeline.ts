/**
 * Post-scan AI pipeline: Prompt Weaver → CodeForge-v2 → AI-Assist (Think Tank).
 *
 * Every completed portfolio scan kicks this off automatically. The three
 * stages read the scan's ranked recommendations and produce, in order:
 *
 *   1. prompt-weaver — one implementation-ready prompt per recommended repo.
 *   2. codeforge-v2  — a bounded build plan for each woven prompt.
 *   3. ai-assist     — a finality verdict plus present-value range per repo.
 *
 * Free models only: the model chain is pinned to OpenRouter `:free` slugs here
 * regardless of the model the user selected for the scan itself, so these
 * stages can never spend paid tokens. State is persisted into
 * `analyses.post_scan_pipeline` after every stage so the client can poll.
 */

import type { SupabaseClient } from "@workspace/db";
import { callAIJson } from "./call-ai-json";
import { classifyProviderFailure, type AIProviderConfig, type AIRequest } from "./ai-provider";
import { normalizeCredentialValue, platformAiKey } from "./credentials";

export const POST_SCAN_STAGES = ["prompt-weaver", "codeforge-v2", "ai-assist"] as const;
export type PostScanStageId = (typeof POST_SCAN_STAGES)[number];

export const POST_SCAN_STAGE_LABELS: Record<PostScanStageId, string> = {
  "prompt-weaver": "Prompt Weaver",
  "codeforge-v2": "CodeForge-v2",
  "ai-assist": "AI-Assist (Think Tank)",
};

/**
 * Free OpenRouter roster, verified with a real JSON completion on 2026-12-01.
 * Every entry is a `:free` slug with zero prompt/completion pricing.
 *
 * The shared OPENROUTER_FREE_AGENT_CHAIN is intentionally not reused here: its
 * first entry is the retired "agent pool" sentinel, which `callAI` expands into
 * a chain that ends in a paid continuity batch, and two of its free slugs now
 * return 404 from OpenRouter. The runner falls through this roster in order, so
 * a retired or rate-limited free model never fails the stage.
 */
export const POST_SCAN_FREE_MODELS: readonly string[] = [
  "nvidia/nemotron-3.5-super-vl:free",
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "google/gemma-4-31b-it:free",
];

/** Maximum recommendations fed into the free-tier stages. */
export const POST_SCAN_MAX_ITEMS = 6;

const STAGE_TIMEOUT_MS = 150_000;

export type PostScanStageStatus = "queued" | "running" | "complete" | "failed";
export type PostScanPipelineStatus = "running" | "complete" | "failed";

export interface PostScanPipelineItem {
  repo: string;
  repos: string[];
  kind: string;
  title: string;
  pitch: string;
  next_steps: string[];
  tech_stack: string[];
  estimated_hours: number | null;
  rank: number;
}

export interface WovenPrompt {
  repo: string;
  objective: string;
  prompt: string;
  guardrails: string[];
  acceptance_checks: string[];
}

export interface CodeForgeStep {
  order: number;
  title: string;
  files: string[];
  change: string;
  verify: string;
}

export interface CodeForgePlan {
  repo: string;
  steps: CodeForgeStep[];
  risks: string[];
  estimated_hours: number | null;
}

export type FinalityVerdict = "ship_ready" | "nearly_ready" | "not_ready";

export interface ThinkTankVerdict {
  repo: string;
  finality: FinalityVerdict;
  confidence: number;
  valuation_usd: { low: number; high: number } | null;
  blockers: string[];
  rationale: string;
}

export interface WeaverOutput {
  prompts: WovenPrompt[];
}

export interface CodeForgeOutput {
  plans: CodeForgePlan[];
}

export interface ThinkTankOutput {
  verdicts: ThinkTankVerdict[];
  portfolio_verdict: string;
}

export interface PostScanStageResult {
  status: PostScanStageStatus;
  model: string | null;
  started_at: string | null;
  completed_at: string | null;
  error: string | null;
  output: WeaverOutput | CodeForgeOutput | ThinkTankOutput | null;
}

export interface PostScanPipelineState {
  version: 1;
  status: PostScanPipelineStatus;
  current_stage: PostScanStageId | null;
  free_models_only: true;
  recommendation_count: number;
  models: Partial<Record<PostScanStageId, string>>;
  stages: Record<PostScanStageId, PostScanStageResult>;
  error: string | null;
  started_at: string;
  updated_at: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

/** Validate that a value can be serialized to valid JSON for Postgres jsonb. */
function assertJsonSafe(value: unknown, path = "root"): void {
  const seen = new WeakSet<object>();
  function check(val: unknown, p: string): void {
    if (val === null || val === undefined) return;
    switch (typeof val) {
      case "string":
      case "boolean":
      case "number":
        if (typeof val === "number" && !Number.isFinite(val)) {
          throw new Error(`Non-finite number at ${p}: ${val}`);
        }
        return;
      case "object":
        if (seen.has(val)) throw new Error(`Circular reference at ${p}`);
        seen.add(val);
        if (Array.isArray(val)) {
          val.forEach((v, i) => check(v, `${p}[${i}]`));
        } else {
          for (const [k, v] of Object.entries(val)) {
            if (typeof k !== "string") throw new Error(`Non-string key at ${p}`);
            check(v, `${p}.${k}`);
          }
        }
        return;
      default:
        throw new Error(`Unserializable type ${typeof val} at ${p}`);
    }
  }
  check(value, path);
}

function text(value: unknown, max = 4_000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function textList(value: unknown, maxItems = 12, maxChars = 400): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => text(item, maxChars))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
}

function finiteNumber(value: unknown): number | null {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function acceptWeaverOutput(value: unknown): WeaverOutput | null {
  const raw = (value as { prompts?: unknown } | null)?.prompts;
  if (!Array.isArray(raw)) return null;
  const prompts = raw
    .map((entry) => {
      const row = (entry ?? {}) as Record<string, unknown>;
      return {
        repo: text(row.repo, 200),
        objective: text(row.objective, 600),
        prompt: text(row.prompt, 8_000),
        guardrails: textList(row.guardrails),
        acceptance_checks: textList(row.acceptance_checks),
      };
    })
    .filter((entry) => entry.repo.length > 0 && entry.prompt.length > 0);
  return prompts.length > 0 ? { prompts } : null;
}

export function acceptCodeForgeOutput(value: unknown): CodeForgeOutput | null {
  const raw = (value as { plans?: unknown } | null)?.plans;
  if (!Array.isArray(raw)) return null;
  const plans = raw
    .map((entry) => {
      const row = (entry ?? {}) as Record<string, unknown>;
      const steps = Array.isArray(row.steps)
        ? row.steps
            .map((step, index) => {
              const item = (step ?? {}) as Record<string, unknown>;
              const order = finiteNumber(item.order);
              return {
                order: order === null ? index + 1 : clampInt(order, 1, 50),
                title: text(item.title, 300),
                files: textList(item.files, 12, 300),
                change: text(item.change, 2_000),
                verify: text(item.verify, 1_000),
              };
            })
            .filter((step) => step.title.length > 0)
            .slice(0, 10)
        : [];
      const hours = finiteNumber(row.estimated_hours);
      return {
        repo: text(row.repo, 200),
        steps,
        risks: textList(row.risks),
        estimated_hours: hours === null ? null : clampInt(hours, 0, 10_000),
      };
    })
    .filter((plan) => plan.repo.length > 0 && plan.steps.length > 0);
  return plans.length > 0 ? { plans } : null;
}

const FINALITY: FinalityVerdict[] = ["ship_ready", "nearly_ready", "not_ready"];

export function acceptThinkTankOutput(value: unknown): ThinkTankOutput | null {
  const row = (value ?? {}) as { verdicts?: unknown; portfolio_verdict?: unknown };
  if (!Array.isArray(row.verdicts)) return null;
  const verdicts = row.verdicts
    .map((entry) => {
      const item = (entry ?? {}) as Record<string, unknown>;
      const finality = FINALITY.includes(item.finality as FinalityVerdict)
        ? (item.finality as FinalityVerdict)
        : "not_ready";
      const confidence = finiteNumber(item.confidence);
      const valuation = (item.valuation_usd ?? null) as { low?: unknown; high?: unknown } | null;
      const low = finiteNumber(valuation?.low);
      const high = finiteNumber(valuation?.high);
      const valuationRange =
        low !== null && high !== null && low >= 0 && high >= 0
          ? { low: Math.round(Math.min(low, high)), high: Math.round(Math.max(low, high)) }
          : null;
      return {
        repo: text(item.repo, 200),
        finality,
        confidence: confidence === null ? 0 : clampInt(confidence, 0, 100),
        valuation_usd: valuationRange,
        blockers: textList(item.blockers),
        rationale: text(item.rationale, 1_200),
      };
    })
    .filter((verdict) => verdict.repo.length > 0);
  if (verdicts.length === 0) return null;
  return { verdicts, portfolio_verdict: text(row.portfolio_verdict, 2_000) };
}

/**
 * Resolve an OpenRouter key that can serve the free roster. A user's own
 * OpenRouter BYOK key wins; otherwise the platform key is used. Non-OpenRouter
 * scan credentials cannot serve these stages, so they fall back to the platform
 * key rather than silently running on a paid provider.
 */
export function resolveFreePipelineKey(ai: Pick<AIProviderConfig, "provider" | "apiKey"> | null): string | null {
  const byok = ai && ai.provider === "openrouter" ? normalizeCredentialValue(ai.apiKey) : null;
  return byok ?? platformAiKey("openrouter");
}

/**
 * Free models to try for a stage, in order. Each stage starts at a different
 * roster entry so one rate-limited model does not stall all three stages.
 */
export function freeStageModels(stageIndex: number): string[] {
  const models = POST_SCAN_FREE_MODELS;
  if (models.length === 0) return [];
  const start = ((stageIndex % models.length) + models.length) % models.length;
  return [...models.slice(start), ...models.slice(0, start)];
}

function emptyStages(): Record<PostScanStageId, PostScanStageResult> {
  return {
    "prompt-weaver": { status: "queued", model: null, started_at: null, completed_at: null, error: null, output: null },
    "codeforge-v2": { status: "queued", model: null, started_at: null, completed_at: null, error: null, output: null },
    "ai-assist": { status: "queued", model: null, started_at: null, completed_at: null, error: null, output: null },
  };
}

export function initialPipelineState(itemCount: number): PostScanPipelineState {
  const stamp = nowIso();
  return {
    version: 1,
    status: "running",
    current_stage: null,
    free_models_only: true,
    recommendation_count: itemCount,
    models: {},
    stages: emptyStages(),
    error: null,
    started_at: stamp,
    updated_at: stamp,
  };
}

async function persistPipelineState(
  supabase: SupabaseClient,
  analysisId: string,
  state: PostScanPipelineState,
): Promise<void> {
  state.updated_at = nowIso();
  // Validate JSON before sending to Postgres to catch NaN, Infinity, circular refs, etc.
  try {
    assertJsonSafe(state);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Invalid JSON in pipeline state";
    console.error(`[post-scan-pipeline] JSON validation failed for analysis ${analysisId}:`, msg);
    // Don't throw - mark the pipeline as failed but don't crash the worker
    state.status = "failed";
    state.error = `JSON validation failed: ${msg}`;
    state.current_stage = null;
  }
  const { error } = await supabase
    .from("analyses")
    .update({
      post_scan_pipeline: state,
      post_scan_pipeline_status: state.status,
      post_scan_pipeline_updated_at: state.updated_at,
    })
    .eq("id", analysisId);
  if (error) {
    // Older deployments may not have the columns yet; the run still completes
    // and the failure is visible in the API logs rather than the scan itself.
    console.warn("[post-scan-pipeline] could not persist state:", error.message);
  }
}

const WEAVER_SYSTEM = `You are Prompt Weaver inside RepoFinisher.
For each repository recommendation you receive, write ONE implementation-ready prompt an autonomous coding agent can execute end to end.
Rules:
- Use only evidence present in the recommendation. Never invent files, versions, customers, or market facts.
- Each prompt is 90-160 words, imperative, states scope and a clear stop condition.
- guardrails: 2-4 short constraints (no new paid services, preserve existing UX and data, keep the change reversible).
- acceptance_checks: 2-4 observable, testable outcomes.
Return JSON only in this shape:
{"prompts":[{"repo":"owner/name","objective":"...","prompt":"...","guardrails":["..."],"acceptance_checks":["..."]}]}`;

const CODEFORGE_SYSTEM = `You are CodeForge-v2 inside RepoFinisher.
Turn each woven implementation prompt into a bounded build plan a coding agent can follow.
Rules:
- 3-6 ordered steps. Every step names concrete files or modules, the change, and how to verify it.
- Prefer the smallest change that satisfies the prompt's acceptance checks.
- risks: real risks only. Never invent dependencies, credentials, or services.
Return JSON only in this shape:
{"plans":[{"repo":"owner/name","steps":[{"order":1,"title":"...","files":["path"],"change":"...","verify":"..."}],"risks":["..."],"estimated_hours":6}]}`;

const THINK_TANK_SYSTEM = `You are AI-Assist, RepoFinisher's Think Tank reviewer.
Decide finality and value for each repository from the plan evidence you receive.
Rules:
- finality is ship_ready (nothing material left), nearly_ready (small bounded work), or not_ready (material work remains).
- confidence (0-100) reflects evidence strength, never optimism.
- valuation_usd is a defensible present-value range for the repo as it stands today; low <= high; no invented market data.
- blockers: concrete remaining work only.
Return JSON only in this shape:
{"verdicts":[{"repo":"owner/name","finality":"ship_ready","confidence":70,"valuation_usd":{"low":1000,"high":4000},"blockers":["..."],"rationale":"..."}],"portfolio_verdict":"..."}`;

function stageRequest(system: string, payload: unknown): AIRequest {
  return {
    messages: [
      { role: "system", content: system },
      { role: "user", content: JSON.stringify(payload) },
    ],
    timeoutMs: STAGE_TIMEOUT_MS,
    retryBudget: 1,
    thinkingLevel: "low",
  };
}

export interface RunPostScanPipelineArgs {
  supabase: SupabaseClient;
  analysisId: string;
  items: PostScanPipelineItem[];
  ai: Pick<AIProviderConfig, "provider" | "apiKey"> | null;
}

/**
 * Run all three stages in order and persist state after each one. Never throws:
 * a failure is recorded in the stage + pipeline state so the scan result stays
 * usable and the client can show what happened.
 */
export async function runPostScanPipeline({
  supabase,
  analysisId,
  items,
  ai,
}: RunPostScanPipelineArgs): Promise<PostScanPipelineState> {
  const capped = items.slice(0, POST_SCAN_MAX_ITEMS);
  const state = initialPipelineState(capped.length);

  const apiKey = resolveFreePipelineKey(ai);
  if (!apiKey) {
    state.status = "failed";
    state.error =
      "No OpenRouter key is available for the free model chain. Add an OpenRouter key in Settings to run Prompt Weaver, CodeForge-v2, and AI-Assist.";
    await persistPipelineState(supabase, analysisId, state);
    return state;
  }
  if (capped.length === 0) {
    state.status = "failed";
    state.error = "The scan produced no recommendations for the post-scan pipeline.";
    await persistPipelineState(supabase, analysisId, state);
    return state;
  }

  await persistPipelineState(supabase, analysisId, state);

  const runStage = async <T>(
    stage: PostScanStageId,
    stageIndex: number,
    system: string,
    payload: unknown,
    accept: (value: unknown) => T | null,
  ): Promise<T | null> => {
    const candidates = freeStageModels(stageIndex);
    const startedAt = nowIso();
    state.current_stage = stage;
    state.stages[stage] = {
      status: "running",
      model: candidates[0] ?? null,
      started_at: startedAt,
      completed_at: null,
      error: null,
      output: null,
    };
    await persistPipelineState(supabase, analysisId, state);

    const attempts: string[] = [];
    for (const model of candidates) {
      try {
        const output = await callAIJson<T>(
          stageRequest(system, payload),
          { provider: "openrouter", model, apiKey, reasoningEffort: null },
          accept,
        );
        state.models[stage] = model;
        state.stages[stage] = {
          status: "complete",
          model,
          started_at: startedAt,
          completed_at: nowIso(),
          error: null,
          output: output as PostScanStageResult["output"],
        };
        await persistPipelineState(supabase, analysisId, state);
        return output;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        attempts.push(`${model}: ${message.slice(0, 160)}`);
        const kind = classifyProviderFailure(error);
        // A bad key or exhausted credit fails every free model the same way.
        if (kind === "auth" || kind === "payment") break;
      }
    }

    state.stages[stage] = {
      status: "failed",
      model: candidates[0] ?? null,
      started_at: startedAt,
      completed_at: nowIso(),
      error: (attempts.join(" | ") || "No free model was available for this stage").slice(0, 800),
      output: null,
    };
    state.status = "failed";
    state.current_stage = null;
    state.error = `${POST_SCAN_STAGE_LABELS[stage]} failed on every free model. ${attempts[0] ?? ""}`.trim().slice(0, 500);
    await persistPipelineState(supabase, analysisId, state);
    return null;
  };

  const weaver = await runStage<WeaverOutput>(
    "prompt-weaver",
    0,
    WEAVER_SYSTEM,
    { recommendations: capped },
    acceptWeaverOutput,
  );
  if (!weaver) return state;

  const forge = await runStage<CodeForgeOutput>(
    "codeforge-v2",
    1,
    CODEFORGE_SYSTEM,
    { prompts: weaver.prompts },
    acceptCodeForgeOutput,
  );
  if (!forge) return state;

  const thinkTank = await runStage<ThinkTankOutput>(
    "ai-assist",
    2,
    THINK_TANK_SYSTEM,
    {
      recommendations: capped,
      prompts: weaver.prompts,
      plans: forge.plans,
    },
    acceptThinkTankOutput,
  );
  if (!thinkTank) return state;

  state.status = "complete";
  state.current_stage = null;
  state.error = null;
  await persistPipelineState(supabase, analysisId, state);
  return state;
}
