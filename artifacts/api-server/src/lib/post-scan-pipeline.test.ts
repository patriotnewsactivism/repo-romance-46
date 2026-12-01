import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@workspace/db";
import { OPENROUTER_FREE_AGENT_CHAIN } from "./ai-provider";
import {
  POST_SCAN_FREE_MODELS,
  acceptCodeForgeOutput,
  acceptThinkTankOutput,
  acceptWeaverOutput,
  resolveFreePipelineKey,
  runPostScanPipeline,
  type PostScanPipelineItem,
} from "./post-scan-pipeline";

function chatCompletion(content: string) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function fakeSupabase() {
  const updates: Array<Record<string, unknown>> = [];
  const client = {
    from: () => ({
      update: (payload: Record<string, unknown>) => ({
        eq: async () => {
          updates.push(payload);
          return { error: null };
        },
      }),
    }),
  } as unknown as SupabaseClient;
  return { client, updates };
}

const items: PostScanPipelineItem[] = [
  {
    repo: "owner/alpha",
    repos: ["owner/alpha"],
    kind: "finish",
    title: "Ship alpha",
    pitch: "Alpha is 80% done.",
    next_steps: ["Add checkout", "Deploy"],
    tech_stack: ["react"],
    estimated_hours: 12,
    rank: 0,
  },
];

const weaverPayload = {
  prompts: [
    {
      repo: "owner/alpha",
      objective: "Finish checkout",
      prompt: "Implement checkout end to end.",
      guardrails: ["No new paid services"],
      acceptance_checks: ["A test card completes checkout"],
    },
  ],
};

const forgePayload = {
  plans: [
    {
      repo: "owner/alpha",
      steps: [{ order: 1, title: "Add checkout route", files: ["src/checkout.ts"], change: "Create route", verify: "Test passes" }],
      risks: ["Stripe key required"],
      estimated_hours: 8,
    },
  ],
};

const thinkTankPayload = {
  verdicts: [
    {
      repo: "owner/alpha",
      finality: "nearly_ready",
      confidence: 72,
      valuation_usd: { low: 4000, high: 9000 },
      blockers: ["Checkout missing"],
      rationale: "Small bounded work remains.",
    },
  ],
  portfolio_verdict: "One repo is close to shippable.",
};

// The dev container may carry real OpenRouter keys in its environment; clear
// them so the key-resolution assertions are deterministic, then restore.
const OPENROUTER_ENV_KEYS = ["OPENROUTER_FREE_API_KEY", "OPENROUTER_API_KEY_2", "OPENROUTER_API_KEY"] as const;
const savedEnv = Object.fromEntries(OPENROUTER_ENV_KEYS.map((key) => [key, process.env[key]]));

beforeEach(() => {
  for (const key of OPENROUTER_ENV_KEYS) delete process.env[key];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const key of OPENROUTER_ENV_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("runPostScanPipeline", () => {
  it("runs Prompt Weaver → CodeForge-v2 → AI-Assist in order on free models only", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(chatCompletion(JSON.stringify(weaverPayload)))
      .mockResolvedValueOnce(chatCompletion(JSON.stringify(forgePayload)))
      .mockResolvedValueOnce(chatCompletion(JSON.stringify(thinkTankPayload)));
    const { client, updates } = fakeSupabase();

    const state = await runPostScanPipeline({
      supabase: client,
      analysisId: "analysis-1",
      items,
      ai: { provider: "openrouter", apiKey: "byok-key" },
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const bodies = fetchMock.mock.calls.map((call) => JSON.parse(String((call[1] as RequestInit).body)));
    expect(bodies.map((body) => body.model)).toEqual(POST_SCAN_FREE_MODELS.slice(0, 3));
    for (const body of bodies) {
      expect(body.model.endsWith(":free")).toBe(true);
      // The pooled free-agent sentinel opts into a chain that ends in a paid
      // continuity batch, so these stages must never pin it.
      expect(body.model).not.toBe(OPENROUTER_FREE_AGENT_CHAIN[0]);
      for (const model of (body.models as string[] | undefined) ?? []) {
        expect(model.endsWith(":free")).toBe(true);
      }
    }
    // Weaver receives the ranked recommendations, CodeForge the woven prompts,
    // AI-Assist the plans.
    expect(JSON.parse(bodies[0].messages[1].content).recommendations[0].repo).toBe("owner/alpha");
    expect(JSON.parse(bodies[1].messages[1].content).prompts).toHaveLength(1);
    expect(JSON.parse(bodies[2].messages[1].content).plans).toHaveLength(1);

    expect(state.status).toBe("complete");
    expect(state.free_models_only).toBe(true);
    expect(state.stages["prompt-weaver"].status).toBe("complete");
    expect(state.stages["codeforge-v2"].status).toBe("complete");
    expect(state.stages["ai-assist"].status).toBe("complete");
    expect(state.stages["ai-assist"].output).toMatchObject({ portfolio_verdict: thinkTankPayload.portfolio_verdict });

    const finalUpdate = updates.at(-1)!;
    expect(finalUpdate.post_scan_pipeline_status).toBe("complete");
    expect((finalUpdate.post_scan_pipeline as { status: string }).status).toBe("complete");
  });

  it("falls through to the next free model when a free slug is retired", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("model not found", { status: 404 }))
      .mockResolvedValueOnce(chatCompletion(JSON.stringify(weaverPayload)))
      .mockResolvedValueOnce(chatCompletion(JSON.stringify(forgePayload)))
      .mockResolvedValueOnce(chatCompletion(JSON.stringify(thinkTankPayload)));
    const { client } = fakeSupabase();

    const state = await runPostScanPipeline({
      supabase: client,
      analysisId: "analysis-2",
      items,
      ai: { provider: "openrouter", apiKey: "byok-key" },
    });

    expect(state.status).toBe("complete");
    expect(state.stages["prompt-weaver"].status).toBe("complete");
    expect(state.stages["prompt-weaver"].model).toBe(POST_SCAN_FREE_MODELS[1]);
  });

  it("records a stage failure and stops instead of running later stages", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => chatCompletion("not json at all"));
    const { client, updates } = fakeSupabase();

    const state = await runPostScanPipeline({
      supabase: client,
      analysisId: "analysis-3",
      items,
      ai: { provider: "openrouter", apiKey: "byok-key" },
    });

    // Every free model gets the initial attempt plus one JSON repair attempt.
    expect(fetchMock).toHaveBeenCalledTimes(POST_SCAN_FREE_MODELS.length * 2);
    expect(state.status).toBe("failed");
    expect(state.stages["prompt-weaver"].status).toBe("failed");
    expect(state.stages["prompt-weaver"].error).toContain(POST_SCAN_FREE_MODELS[0]);
    expect(state.stages["codeforge-v2"].status).toBe("queued");
    expect(updates.at(-1)?.post_scan_pipeline_status).toBe("failed");
  });

  it("fails clearly when no OpenRouter key can serve the free chain", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const { client, updates } = fakeSupabase();

    const state = await runPostScanPipeline({
      supabase: client,
      analysisId: "analysis-4",
      items,
      ai: { provider: "google", apiKey: null },
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.status).toBe("failed");
    expect(state.error).toMatch(/OpenRouter key/i);
    expect(updates).toHaveLength(1);
  });
});

describe("free pipeline helpers", () => {
  it("never returns a paid slug for the failover chain or the pinned model", () => {
    for (const model of POST_SCAN_FREE_MODELS) expect(model.endsWith(":free")).toBe(true);
    expect(POST_SCAN_FREE_MODELS).not.toContain(OPENROUTER_FREE_AGENT_CHAIN[0]);
    expect(POST_SCAN_FREE_MODELS.length).toBeGreaterThanOrEqual(3);
  });

  it("prefers a user's OpenRouter key and otherwise uses the platform key", () => {
    expect(resolveFreePipelineKey({ provider: "openrouter", apiKey: "byok" })).toBe("byok");
    expect(resolveFreePipelineKey({ provider: "google", apiKey: "google-key" })).toBeNull();
    process.env.OPENROUTER_API_KEY = "platform-key";
    expect(resolveFreePipelineKey({ provider: "google", apiKey: "google-key" })).toBe("platform-key");
  });
});

describe("stage output validation", () => {
  it("rejects payloads with no usable entries", () => {
    expect(acceptWeaverOutput({ prompts: [] })).toBeNull();
    expect(acceptWeaverOutput({ prompts: [{ repo: "owner/alpha" }] })).toBeNull();
    expect(acceptCodeForgeOutput({ plans: [{ repo: "owner/alpha", steps: [] }] })).toBeNull();
    expect(acceptThinkTankOutput({ verdicts: [] })).toBeNull();
  });

  it("coerces a permissive free-model payload into the typed shape", () => {
    const weaver = acceptWeaverOutput({ prompts: [{ repo: "owner/alpha", prompt: "Do it", guardrails: "keep UX" }] });
    expect(weaver?.prompts[0]).toMatchObject({ repo: "owner/alpha", prompt: "Do it", guardrails: [], acceptance_checks: [] });

    const verdicts = acceptThinkTankOutput({
      verdicts: [{ repo: "owner/alpha", finality: "made_up", confidence: 140, valuation_usd: { low: 900, high: 100 } }],
      portfolio_verdict: 42,
    });
    expect(verdicts?.verdicts[0]).toMatchObject({
      finality: "not_ready",
      confidence: 100,
      valuation_usd: { low: 100, high: 900 },
    });
    expect(verdicts?.portfolio_verdict).toBe("");
  });
});
