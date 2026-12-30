"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Pause,
  Play,
  RotateCcw,
  Square,
  Zap,
} from "lucide-react";
import { useResearch } from "@/lib/store/research-store";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { formatDateTime } from "@/lib/services/utils";

const STATUS_BADGE: Record<
  string,
  "neutral" | "info" | "cyan" | "success" | "warning" | "danger"
> = {
  RUNNING: "cyan",
  QUEUED: "info",
  PAUSED: "warning",
  COMPLETED: "success",
  COMPLETED_WITH_ERRORS: "warning",
  CONFIG_REQUIRED: "warning",
  FAILED: "danger",
  CANCELLED: "neutral",
  DRAFT: "neutral",
};

export function ResearchExecutionPanel() {
  const {
    activeProject,
    jobs,
    backendConnected,
    backendStatus,
    backendHint,
    backendHealth,
    createResearchJob,
    runJobAction,
    pushToast,
  } = useResearch();

  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedCities, setSelectedCities] = useState<string[]>([]);
  const [targetCount, setTargetCount] = useState(20);
  const [batchSize, setBatchSize] = useState(5);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!activeProject) return;
    setSelectedCategories(activeProject.categories.map((c) => c.name));
    setSelectedCities(activeProject.locations.slice(0, 2).map((l) => l.city));
  }, [activeProject]);

  if (!activeProject) return null;

  function toggleItem(list: string[], setList: (v: string[]) => void, item: string) {
    setList(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  }

  async function handleLaunch(e: React.FormEvent) {
    e.preventDefault();
    if (selectedCategories.length === 0 || selectedCities.length === 0) {
      pushToast({
        title: "Select scope first",
        description: "Choose at least one category and one target city.",
        variant: "warning",
      });
      return;
    }
    setStarting(true);
    try {
      const job = await createResearchJob({
        categories: selectedCategories,
        cities: selectedCities,
        targetCount: Math.max(1, Number(targetCount) || 20),
        batchSize: Math.max(1, Math.min(20, Number(batchSize) || 5)),
        autoStart: true,
      });
      if (job?.status === "CONFIG_REQUIRED") {
        pushToast({
          title: "Search provider credentials required",
          description: "Job queued honestly as CONFIG_REQUIRED. Add SEARCH_API_KEY in backend/.env.",
          variant: "warning",
        });
      } else {
        pushToast({
          title: "Research job started",
          description: `Running ${job?.totalTasks ?? 0} targeted queries in batches of ${batchSize}.`,
          variant: "success",
        });
      }
    } catch (err) {
      pushToast({
        title: "Unable to create job",
        description: err instanceof Error ? err.message : "Backend error.",
        variant: "error",
      });
    } finally {
      setStarting(false);
    }
  }

  async function handleAction(
    jobId: string,
    action: "start" | "pause" | "resume" | "retry" | "cancel"
  ) {
    try {
      await runJobAction(jobId, action);
      pushToast({
        title: `Job ${action} requested`,
        description: "Updated state persisted in SQLite.",
        variant: "info",
      });
    } catch (err) {
      pushToast({
        title: `Cannot ${action} job`,
        description: err instanceof Error ? err.message : "Backend error.",
        variant: "error",
      });
    }
  }

  const searchReady = Boolean(backendConnected && backendHealth?.searchProviderConfigured);

  return (
    <div className="space-y-4">
      {!searchReady && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/35 bg-[#1b160c] p-4 text-xs leading-relaxed text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="space-y-1">
            <div className="font-semibold">
              {backendStatus === "waking_up"
                ? "FastAPI Backend Waking Up (Cold Start)"
                : !backendConnected
                  ? "FastAPI Backend Not Connected"
                  : "Web Search API Credentials Not Configured"}
            </div>
            <p className="text-amber-100/80">
              {!backendConnected
                ? backendHint ||
                  "The FastAPI backend is not connected yet. Wait for the automatic reconnection or verify RESEARCHPILOT_FASTAPI_URL."
                : "ResearchPilot never simulates live research. Add SEARCH_PROVIDER (tavily | serpapi | brave | google_cse) and SEARCH_API_KEY to backend environment variables."}
            </p>
            {backendConnected && (
              <p className="font-mono text-[11px] text-amber-200/90">
                Optional LLM extraction: LLM_PROVIDER=openai|gemini|anthropic &amp; LLM_API_KEY (without an LLM key, the deterministic HTML/JSON-LD extractor runs strictly on fetched pages).
              </p>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader
            title="Start Research Batch"
            subtitle="Runs real public web queries in rate-limited batches"
            action={
              <Badge variant={searchReady ? "success" : "warning"}>
                {searchReady
                  ? `${backendHealth?.searchProvider} ready`
                  : "Config required"}
              </Badge>
            }
          />
          <CardContent>
            <form onSubmit={handleLaunch} className="space-y-4">
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-300">
                  Professional Categories ({selectedCategories.length})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {activeProject.categories.map((cat) => {
                    const active = selectedCategories.includes(cat.name);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() =>
                          toggleItem(selectedCategories, setSelectedCategories, cat.name)
                        }
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                          active
                            ? "border-blue-500/70 bg-blue-500/18 text-blue-100"
                            : "border-slate-700 bg-[#09101d] text-slate-400 hover:border-slate-500"
                        }`}
                      >
                        {cat.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-300">
                  Target Cities ({selectedCities.length})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {activeProject.locations.map((loc) => {
                    const active = selectedCities.includes(loc.city);
                    return (
                      <button
                        key={loc.id}
                        type="button"
                        onClick={() =>
                          toggleItem(selectedCities, setSelectedCities, loc.city)
                        }
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                          active
                            ? "border-cyan-500/70 bg-cyan-500/15 text-cyan-100"
                            : "border-slate-700 bg-[#09101d] text-slate-400 hover:border-slate-500"
                        }`}
                      >
                        P{loc.priority} · {loc.city}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Discover Target"
                  type="number"
                  min={1}
                  max={500}
                  value={targetCount}
                  onChange={(e) => setTargetCount(Number(e.target.value))}
                />
                <Input
                  label="Batch Size"
                  type="number"
                  min={1}
                  max={20}
                  value={batchSize}
                  onChange={(e) => setBatchSize(Number(e.target.value))}
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                className="w-full"
                loading={starting}
                disabled={!backendConnected}
                iconLeft={<Zap className="h-4 w-4" />}
              >
                {searchReady ? "Start Research Job" : "Queue Job (Needs Search Key)"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader
            title={`Background Research Jobs (${jobs.length})`}
            subtitle="Live progress, failures, duplicate warnings, and pause/resume/retry controls"
          />
          <CardContent className="space-y-3 max-h-[520px] overflow-y-auto">
            {jobs.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No research jobs created for this project yet.
              </div>
            ) : (
              jobs.map((job) => (
                <div
                  key={job.id}
                  className="rounded-xl border border-slate-800 bg-[#09101d] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-slate-100">
                          {job.title}
                        </span>
                        <Badge variant={STATUS_BADGE[job.status] ?? "neutral"}>
                          {job.status}
                        </Badge>
                      </div>
                      <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                        Provider: {job.searchProvider} · LLM: {job.llmEnabled ? "on" : "rule-based"} · Created {formatDateTime(job.createdAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(job.status === "QUEUED" ||
                        job.status === "PAUSED" ||
                        job.status === "CONFIG_REQUIRED") && (
                        <Button
                          variant="subtle"
                          size="xs"
                          iconLeft={<Play className="h-3 w-3" />}
                          onClick={() =>
                            handleAction(
                              job.id,
                              job.status === "PAUSED" ? "resume" : "start"
                            )
                          }
                        >
                          {job.status === "PAUSED" ? "Resume" : "Start"}
                        </Button>
                      )}
                      {job.status === "RUNNING" && (
                        <Button
                          variant="secondary"
                          size="xs"
                          iconLeft={<Pause className="h-3 w-3" />}
                          onClick={() => handleAction(job.id, "pause")}
                        >
                          Pause
                        </Button>
                      )}
                      {(job.failedTasks > 0 || job.status === "COMPLETED_WITH_ERRORS") && (
                        <Button
                          variant="secondary"
                          size="xs"
                          iconLeft={<RotateCcw className="h-3 w-3" />}
                          onClick={() => handleAction(job.id, "retry")}
                        >
                          Retry Failed
                        </Button>
                      )}
                      {(job.status === "RUNNING" || job.status === "PAUSED") && (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => handleAction(job.id, "cancel")}
                          title="Cancel job"
                        >
                          <Square className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="space-y-1">
                    <div className="flex justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                      <span>
                        Tasks: {job.completedTasks}/{job.totalTasks} done
                        {job.failedTasks > 0 ? ` · ${job.failedTasks} failed` : ""}
                      </span>
                      <span>{job.progressPercent}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-300"
                        style={{ width: `${job.progressPercent}%` }}
                      />
                    </div>
                  </div>

                  {/* Job KPI mini strip */}
                  <div className="grid grid-cols-4 gap-2 text-center">
                    {[
                      { label: "Discovered", val: job.recordsDiscovered, tone: "text-cyan-300" },
                      { label: "Verified", val: job.recordsVerified, tone: "text-emerald-300" },
                      { label: "Review", val: job.recordsNeedsReview, tone: "text-amber-300" },
                      { label: "Dup Warns", val: job.duplicateWarnings, tone: "text-rose-300" },
                    ].map((s) => (
                      <div
                        key={s.label}
                        className="rounded-md border border-slate-800/80 bg-[#0d1525] py-1.5"
                      >
                        <div className={`font-mono text-xs font-semibold tabular-nums ${s.tone}`}>
                          {s.val}
                        </div>
                        <div className="text-[10px] text-slate-500">{s.label}</div>
                      </div>
                    ))}
                  </div>

                  {job.errorMessage && (
                    <div className="rounded-md border border-amber-500/30 bg-amber-500/8 px-3 py-2 text-[11px] text-amber-100">
                      {job.errorMessage}
                    </div>
                  )}

                  {job.taskLog.length > 0 && (
                    <div className="max-h-24 overflow-y-auto rounded-md border border-slate-800/70 bg-[#060a13] px-2.5 py-2 font-mono text-[10px] text-slate-400 space-y-1">
                      {job.taskLog.slice(0, 6).map((entry, idx) => (
                        <div key={idx} className="truncate">
                          {entry.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
