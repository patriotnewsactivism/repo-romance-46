import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Gavel,
  Loader2,
  Sparkles,
  Wrench,
} from 'lucide-react';

type StageStatus = 'queued' | 'running' | 'complete' | 'failed';
type PipelineStatus = 'running' | 'complete' | 'failed';
type StageId = 'prompt-weaver' | 'codeforge-v2' | 'ai-assist';

interface WovenPrompt {
  repo: string;
  objective: string;
  prompt: string;
  guardrails: string[];
  acceptance_checks: string[];
}

interface CodeForgeStep {
  order: number;
  title: string;
  files: string[];
  change: string;
  verify: string;
}

interface CodeForgePlan {
  repo: string;
  steps: CodeForgeStep[];
  risks: string[];
  estimated_hours: number | null;
}

interface ThinkTankVerdict {
  repo: string;
  finality: 'ship_ready' | 'nearly_ready' | 'not_ready';
  confidence: number;
  valuation_usd: { low: number; high: number } | null;
  blockers: string[];
  rationale: string;
}

interface StageResult {
  status: StageStatus;
  model: string | null;
  started_at: string | null;
  completed_at: string | null;
  error: string | null;
  output: { prompts?: WovenPrompt[]; plans?: CodeForgePlan[]; verdicts?: ThinkTankVerdict[]; portfolio_verdict?: string } | null;
}

interface PipelineState {
  status: PipelineStatus;
  current_stage: StageId | null;
  free_models_only: boolean;
  recommendation_count: number;
  models: Partial<Record<StageId, string>>;
  stages: Partial<Record<StageId, StageResult>>;
  error: string | null;
  started_at: string;
  updated_at: string;
}

const STAGES: Array<{ id: StageId; label: string; blurb: string; icon: typeof Sparkles }> = [
  {
    id: 'prompt-weaver',
    label: 'Prompt Weaver',
    blurb: 'Weaves one implementation-ready prompt per recommended repo.',
    icon: Sparkles,
  },
  {
    id: 'codeforge-v2',
    label: 'CodeForge-v2',
    blurb: 'Turns each woven prompt into a bounded, verifiable build plan.',
    icon: Wrench,
  },
  {
    id: 'ai-assist',
    label: 'AI-Assist (Think Tank)',
    blurb: 'Rules on finality and present value from the plan evidence.',
    icon: Gavel,
  },
];

export function readPostScanPipeline(analysis: unknown): PipelineState | null {
  const raw = (analysis as { post_scan_pipeline?: unknown } | null)?.post_scan_pipeline;
  if (!raw || typeof raw !== 'object') return null;
  const state = raw as PipelineState;
  if (!state.stages || typeof state.stages !== 'object') return null;
  return state;
}

export function isPostScanPipelineRunning(analysis: unknown): boolean {
  return readPostScanPipeline(analysis)?.status === 'running';
}

function money(value: number) {
  if (!Number.isFinite(value)) return '$0';
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(value >= 100_000 ? 0 : 1)}k`;
  return `$${Math.round(value).toLocaleString()}`;
}

function StatusBadge({ status }: { status: StageStatus }) {
  if (status === 'complete') {
    return (
      <Badge variant="secondary" className="gap-1 border-emerald-500/40 text-emerald-300">
        <CheckCircle2 className="w-3 h-3" /> Complete
      </Badge>
    );
  }
  if (status === 'running') {
    return (
      <Badge variant="secondary" className="gap-1 border-primary/40 text-primary">
        <Loader2 className="w-3 h-3 animate-spin" /> Running
      </Badge>
    );
  }
  if (status === 'failed') {
    return (
      <Badge variant="secondary" className="gap-1 border-destructive/40 text-destructive">
        <AlertTriangle className="w-3 h-3" /> Failed
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="gap-1 text-muted-foreground">
      <CircleDashed className="w-3 h-3" /> Queued
    </Badge>
  );
}

function PromptOutput({ output }: { output: StageResult['output'] }) {
  const prompts = output?.prompts ?? [];
  if (prompts.length === 0) return <p className="text-sm text-muted-foreground">No prompts were produced.</p>;
  return (
    <div className="space-y-4">
      {prompts.map((item, index) => (
        <div key={`${item.repo}-${index}`} className="rounded-lg border border-border/70 bg-muted/20 p-4 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs">{item.repo}</Badge>
            {item.objective && <span className="text-sm font-medium">{item.objective}</span>}
          </div>
          <p className="text-sm whitespace-pre-wrap break-words text-foreground/90">{item.prompt}</p>
          {item.guardrails.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {item.guardrails.map((guardrail) => (
                <Badge key={guardrail} variant="secondary" className="text-xs font-normal">{guardrail}</Badge>
              ))}
            </div>
          )}
          {item.acceptance_checks.length > 0 && (
            <ul className="space-y-1">
              {item.acceptance_checks.map((check) => (
                <li key={check} className="flex items-start gap-2 text-sm text-muted-foreground">
                  <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-400" />
                  <span className="break-words">{check}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

function PlanOutput({ output }: { output: StageResult['output'] }) {
  const plans = output?.plans ?? [];
  if (plans.length === 0) return <p className="text-sm text-muted-foreground">No build plans were produced.</p>;
  return (
    <div className="space-y-4">
      {plans.map((plan, index) => (
        <div key={`${plan.repo}-${index}`} className="rounded-lg border border-border/70 bg-muted/20 p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs">{plan.repo}</Badge>
            {plan.estimated_hours !== null && (
              <span className="text-xs text-muted-foreground">~{plan.estimated_hours}h</span>
            )}
          </div>
          <ol className="space-y-3">
            {plan.steps.map((step) => (
              <li key={`${plan.repo}-${step.order}-${step.title}`} className="space-y-1">
                <div className="flex items-start gap-2">
                  <span className="font-mono text-xs text-primary mt-0.5">{step.order}.</span>
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium break-words">{step.title}</p>
                    {step.files.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {step.files.map((file) => (
                          <Badge key={file} variant="secondary" className="font-mono text-[11px] font-normal">{file}</Badge>
                        ))}
                      </div>
                    )}
                    {step.change && <p className="text-sm text-foreground/90 break-words">{step.change}</p>}
                    {step.verify && <p className="text-xs text-muted-foreground break-words">Verify: {step.verify}</p>}
                  </div>
                </div>
              </li>
            ))}
          </ol>
          {plan.risks.length > 0 && (
            <div className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground/80">Risks: </span>
              {plan.risks.join(' · ')}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function finalityBadge(verdict: ThinkTankVerdict['finality']) {
  if (verdict === 'ship_ready') {
    return <Badge variant="secondary" className="border-emerald-500/40 text-emerald-300">Ship ready</Badge>;
  }
  if (verdict === 'nearly_ready') {
    return <Badge variant="secondary" className="border-amber-500/40 text-amber-300">Nearly ready</Badge>;
  }
  return <Badge variant="secondary" className="border-destructive/40 text-destructive">Not ready</Badge>;
}

function VerdictOutput({ output }: { output: StageResult['output'] }) {
  const verdicts = output?.verdicts ?? [];
  if (verdicts.length === 0) return <p className="text-sm text-muted-foreground">No verdicts were produced.</p>;
  return (
    <div className="space-y-4">
      {verdicts.map((verdict, index) => (
        <div key={`${verdict.repo}-${index}`} className="rounded-lg border border-border/70 bg-muted/20 p-4 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs">{verdict.repo}</Badge>
            {finalityBadge(verdict.finality)}
            <span className="text-xs text-muted-foreground">{verdict.confidence}% confidence</span>
            {verdict.valuation_usd && (
              <span className="text-sm font-medium text-foreground">
                {money(verdict.valuation_usd.low)}–{money(verdict.valuation_usd.high)}
              </span>
            )}
          </div>
          {verdict.rationale && <p className="text-sm text-foreground/90 break-words">{verdict.rationale}</p>}
          {verdict.blockers.length > 0 && (
            <ul className="space-y-1">
              {verdict.blockers.map((blocker) => (
                <li key={blocker} className="flex items-start gap-2 text-sm text-muted-foreground">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-400" />
                  <span className="break-words">{blocker}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
      {output?.portfolio_verdict && (
        <>
          <Separator />
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">Portfolio verdict</p>
            <p className="text-sm text-foreground/90 whitespace-pre-wrap break-words">{output.portfolio_verdict}</p>
          </div>
        </>
      )}
    </div>
  );
}

function StageOutput({ stage, output }: { stage: StageId; output: StageResult['output'] }) {
  if (stage === 'prompt-weaver') return <PromptOutput output={output} />;
  if (stage === 'codeforge-v2') return <PlanOutput output={output} />;
  return <VerdictOutput output={output} />;
}

export function PostScanPipelineView({ analysis }: { analysis: unknown }) {
  const state = readPostScanPipeline(analysis);

  if (!state) {
    return (
      <Card className="p-6">
        <p className="font-semibold">Post-scan AI pipeline</p>
        <p className="text-sm text-muted-foreground mt-1">
          This scan ran before the pipeline existed. Rerun the analysis to run Prompt Weaver, CodeForge-v2, and
          AI-Assist on its recommendations.
        </p>
      </Card>
    );
  }

  const current = STAGES.find((stage) => stage.id === state.current_stage);

  return (
    <div className="space-y-4">
      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold">Post-scan AI pipeline</p>
              <Badge variant="secondary" className="text-xs">Free models only</Badge>
              {state.status === 'complete' && (
                <Badge variant="secondary" className="gap-1 border-emerald-500/40 text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" /> Complete
                </Badge>
              )}
              {state.status === 'running' && (
                <Badge variant="secondary" className="gap-1 border-primary/40 text-primary">
                  <Loader2 className="w-3 h-3 animate-spin" /> {current ? current.label : 'Starting'}
                </Badge>
              )}
              {state.status === 'failed' && (
                <Badge variant="secondary" className="gap-1 border-destructive/40 text-destructive">
                  <AlertTriangle className="w-3 h-3" /> Failed
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground mt-1">
              Runs automatically after every scan · {state.recommendation_count} recommendation
              {state.recommendation_count === 1 ? '' : 's'} in scope
            </p>
          </div>
        </div>
        {state.error && <p className="text-sm text-destructive mt-3 break-words">{state.error}</p>}
      </Card>

      {STAGES.map((stage) => {
        const result = state.stages[stage.id];
        const status: StageStatus = result?.status ?? 'queued';
        const Icon = stage.icon;
        return (
          <Card key={stage.id} className="p-6 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Icon className="w-5 h-5 text-primary mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold">{stage.label}</p>
                  <p className="text-sm text-muted-foreground">{stage.blurb}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {result?.model && <Badge variant="outline" className="font-mono text-[11px]">{result.model}</Badge>}
                <StatusBadge status={status} />
              </div>
            </div>
            {result?.error && <p className="text-sm text-destructive break-words">{result.error}</p>}
            {status === 'complete' && result?.output && <StageOutput stage={stage.id} output={result.output} />}
            {status === 'queued' && (
              <p className="text-sm text-muted-foreground">Waiting for the previous stage to finish.</p>
            )}
          </Card>
        );
      })}
    </div>
  );
}
